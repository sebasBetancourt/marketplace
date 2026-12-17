"use client";

import { Gift, Package, ShoppingCart } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, type FormEvent } from "react";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Seccion } from "@/components/Seccion";
import { Alerta } from "@/components/ui/Alerta";
import { Boton } from "@/components/ui/Boton";
import { Campo } from "@/components/ui/Campo";
import { useBilletera, type SaldoBilletera } from "@/features/bonos/bonos";
import { AvisoBloqueo } from "@/features/carrito/AvisoBloqueo";
import { useCarrito, type ItemCarrito } from "@/features/carrito/CarritoProvider";
import { api } from "@/lib/api/client";
import { esErrorApi, llamar } from "@/lib/api/errores";
import { formatoCOP } from "@/lib/formato";

// Valor sin IVA de lo que la ferretería ve con precio, y si todo tiene precio.
function subtotalProveedor(items: ItemCarrito[], slug: string) {
  let subtotal = 0;
  let completo = true;
  for (const it of items) {
    if (it.producto.proveedor.slug !== slug) continue;
    const { estado, valor } = it.producto.precio;
    if (estado === "visible" && valor !== null) subtotal += valor * it.cantidad;
    else completo = false;
  }
  return { subtotal, completo };
}

// Último paso: dónde entregar y notas para los proveedores. Al enviar, la API
// crea un pedido con un subpedido por proveedor y vacía el carrito.
export function EnviarPedido() {
  const carrito = useCarrito();
  const router = useRouter();
  const idNotas = useId();
  const [ciudad, setCiudad] = useState<string | null>(null);
  const [direccion, setDireccion] = useState<string | null>(null);
  const [notas, setNotas] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [errores, setErrores] = useState<{ direccion?: string; notas?: string; general?: string; bonos?: string }>({});
  const billetera = useBilletera();
  // Saldo que la ferretería decide usar con cada distribuidora (slug → monto).
  const [usos, setUsos] = useState<Record<string, number>>({});

  // Precarga la dirección registrada de la ferretería (se puede cambiar).
  useEffect(() => {
    let vigente = true;
    llamar(api.GET("/pedidos/mios/entrega"))
      .then((d) => {
        if (!vigente) return;
        setCiudad(d.ciudad);
        setDireccion((actual) => actual ?? d.direccion);
      })
      .catch(() => vigente && setDireccion((actual) => actual ?? ""));
    return () => {
      vigente = false;
    };
  }, []);

  const items = carrito.items ?? [];
  if (!carrito.listo) return <div aria-label="Cargando" className="h-64 animate-pulse rounded-xl bg-white" />;
  if (items.length === 0 && !enviando) {
    return (
      <Seccion>
        <EstadoVacio
          icono={ShoppingCart}
          titulo="Tu carrito está vacío"
          descripcion="Agrega productos para hacer un pedido."
          accion={{ href: "/productos", texto: "Ver catálogo" }}
        />
      </Seccion>
    );
  }

  const noDisponibles = items.filter((i) => !i.disponible).length;
  const slugs = new Set(items.map((i) => i.producto.proveedor.slug));
  const proveedores = slugs.size;
  const conSaldo = (billetera.saldos ?? []).filter((b) => b.saldo > 0 && slugs.has(b.proveedor_slug));
  const totalUsado = Object.entries(usos).reduce((a, [slug, monto]) => (slugs.has(slug) ? a + monto : a), 0);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!direccion?.trim()) {
      setErrores({ direccion: "Escribe a dónde llevamos el pedido" });
      return;
    }
    setErrores({});
    setEnviando(true);
    try {
      const bonos = Object.entries(usos)
        .filter(([slug, monto]) => monto > 0 && slugs.has(slug))
        .map(([proveedor, monto]) => ({ proveedor, monto }));
      const pedido = await llamar(api.POST("/pedidos", { body: { direccion_entrega: direccion, notas, bonos } }));
      await carrito.recargar();
      router.push(`/mis-pedidos/${pedido.id}?enviado=1`);
    } catch (err) {
      setEnviando(false);
      if (esErrorApi(err) && (err.codigo === "productos_no_disponibles" || err.codigo === "cliente_bloqueado")) {
        // El carrito recargado trae lo que hay que quitar (o los bloqueos, con su motivo).
        await carrito.recargar();
        setErrores({ general: err.message });
      } else if (esErrorApi(err) && err.campo === "direccion_entrega") {
        setErrores({ direccion: err.message });
      } else if (esErrorApi(err) && (err.codigo === "saldo_insuficiente" || err.campo === "bonos")) {
        setErrores({ bonos: err.message });
      } else if (esErrorApi(err) && err.campo === "notas") {
        setErrores({ notas: err.message });
      } else {
        setErrores({ general: err instanceof Error ? err.message : "No pudimos enviar tu pedido. Intenta de nuevo." });
      }
    }
  }

  return (
    <form onSubmit={enviar} noValidate className="grid gap-4 lg:grid-cols-[1fr_20rem] lg:items-start">
      <div className="flex min-w-0 flex-col gap-4">
        {carrito.bloqueos.map((b) => (
          <AvisoBloqueo key={b.proveedor_slug} bloqueo={b} />
        ))}
        <Seccion titulo="Entrega">
          <div className="flex flex-col gap-4">
            {errores.general && (
              <Alerta>
                {errores.general}{" "}
                <Link href="/carrito" className="font-semibold underline">
                  Revisar el carrito
                </Link>
              </Alerta>
            )}
            <Campo
              etiqueta="Dirección de entrega"
              ayuda={ciudad ? `En ${ciudad}. Si esta vez es en otro lugar, cámbiala aquí.` : undefined}
              value={direccion ?? ""}
              onChange={(e) => setDireccion(e.target.value)}
              disabled={direccion === null}
              maxLength={300}
              autoComplete="street-address"
              error={errores.direccion}
            />
            <div className="flex flex-col gap-1.5">
              <label htmlFor={idNotas} className="text-sm font-semibold text-zinc-800">
                Notas para los proveedores<span className="ml-1 font-normal text-zinc-500">(opcional)</span>
              </label>
              <textarea
                id={idNotas}
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
                maxLength={1000}
                rows={4}
                placeholder="Horario de recibo, persona de contacto, si necesitas factura…"
                aria-invalid={errores.notas ? true : undefined}
                className={`rounded-lg border bg-white px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-marca/60 ${
                  errores.notas ? "border-red-600" : "border-zinc-400 focus:border-tinta"
                }`}
              />
              {errores.notas && <span className="text-xs text-red-700">{errores.notas}</span>}
            </div>
          </div>
        </Seccion>

        {conSaldo.length > 0 && (
          <Seccion titulo="Usar mi saldo de bonos">
            <div className="flex flex-col gap-4">
              {errores.bonos && <Alerta>{errores.bonos}</Alerta>}
              {conSaldo.map((b) => (
                <UsarSaldo
                  key={b.proveedor_slug}
                  saldo={b}
                  limite={subtotalProveedor(items, b.proveedor_slug)}
                  valor={usos[b.proveedor_slug] ?? 0}
                  onCambiar={(v) => setUsos((u) => ({ ...u, [b.proveedor_slug]: v }))}
                />
              ))}
              <p className="text-xs text-zinc-600">
                El saldo queda reservado y se descuenta antes del IVA cuando el proveedor confirma. Si el pedido se cancela o
                se rechaza, vuelve a tu billetera.
              </p>
            </div>
          </Seccion>
        )}
      </div>

      <aside className="rounded-xl bg-white p-5 shadow-xs lg:sticky lg:top-4" aria-label="Tu pedido">
        <h2 className="mb-3 text-lg font-bold text-zinc-900">Tu pedido</h2>
        <ul className="mb-3 flex flex-col gap-2 text-sm">
          {items.map((it) => (
            <li key={it.producto.id} className="flex items-start gap-2">
              <Package className="mt-0.5 size-4 shrink-0 text-zinc-400" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">{it.producto.nombre}</span>
              <span className="shrink-0 tabular-nums text-zinc-600">× {it.cantidad}</span>
            </li>
          ))}
        </ul>
        <p className="text-sm text-zinc-600">
          {proveedores === 1
            ? "Le llega a 1 proveedor."
            : `Le llega a ${proveedores} proveedores: cada uno revisa su parte por separado.`}{" "}
          Los precios finales los acuerdas con cada proveedor.
        </p>
        {totalUsado > 0 && (
          <p className="mt-3 flex items-center gap-2 rounded-lg bg-marca px-3 py-2 text-sm font-semibold text-marca-contraste">
            <Gift className="size-4 shrink-0" aria-hidden="true" />
            Usas <span className="tabular-nums">{formatoCOP(totalUsado)}</span> de tu saldo de bonos.
          </p>
        )}
        {carrito.bloqueos.length > 0 ? (
          <div className="mt-4">
            <Alerta tipo="aviso">
              Un proveedor no está recibiendo pedidos tuyos.{" "}
              <Link href="/carrito" className="font-semibold underline">
                Quita sus productos del carrito
              </Link>{" "}
              para enviar el resto.
            </Alerta>
          </div>
        ) : noDisponibles > 0 ? (
          <div className="mt-4">
            <Alerta tipo="aviso">
              Hay productos que ya no están disponibles.{" "}
              <Link href="/carrito" className="font-semibold underline">
                Quítalos del carrito
              </Link>{" "}
              para enviar tu pedido.
            </Alerta>
          </div>
        ) : (
          <Boton type="submit" cargando={enviando} className="mt-5 w-full py-3">
            Enviar pedido
          </Boton>
        )}
        <Link href="/carrito" className="mt-3 block text-center text-sm font-medium text-marca-texto hover:underline">
          Volver al carrito
        </Link>
      </aside>
    </form>
  );
}

function UsarSaldo({
  saldo,
  limite,
  valor,
  onCambiar,
}: {
  saldo: SaldoBilletera;
  limite: { subtotal: number; completo: boolean };
  valor: number;
  onCambiar: (v: number) => void;
}) {
  const id = useId();
  // Con todos los precios a la vista, no se usa más que el valor del pedido.
  const maximo = limite.completo ? Math.min(saldo.saldo, limite.subtotal) : saldo.saldo;
  const usando = valor > 0;
  return (
    <div className="rounded-lg border border-zinc-200 p-3">
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={usando}
          onChange={(e) => onCambiar(e.target.checked ? maximo : 0)}
          className="mt-1 size-4 accent-zinc-900"
        />
        <span className="text-sm">
          <span className="font-semibold text-zinc-900">Usar mi saldo con {saldo.proveedor_nombre}</span>
          <span className="block text-zinc-600">
            Tienes <strong className="tabular-nums">{formatoCOP(saldo.saldo)}</strong> disponibles
            {saldo.por_vencer > 0 && <> · {formatoCOP(saldo.por_vencer)} vencen pronto</>}.
          </span>
        </span>
      </label>
      {usando && (
        <div className="mt-3 flex flex-wrap items-center gap-2 pl-7 text-sm">
          <label htmlFor={id} className="text-zinc-700">
            Monto a usar
          </label>
          <input
            id={id}
            type="number"
            inputMode="numeric"
            min={1}
            max={maximo}
            step={1}
            value={valor}
            onChange={(e) => onCambiar(Math.max(0, Math.min(maximo, Math.floor(Number(e.target.value) || 0))))}
            className="w-36 rounded-lg border border-zinc-400 px-3 py-1.5 text-right tabular-nums outline-none focus:border-tinta focus:ring-2 focus:ring-marca/60"
          />
          <span className="text-xs text-zinc-500">máximo {formatoCOP(maximo)}</span>
        </div>
      )}
    </div>
  );
}
