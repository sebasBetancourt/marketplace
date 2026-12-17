"use client";

import { Package, ShoppingCart, Store } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Seccion } from "@/components/Seccion";
import { Alerta } from "@/components/ui/Alerta";
import { AvisoBono } from "@/features/bonos/AvisoBono";
import { escalonPara, useEscalones, type Escalon } from "@/features/bonos/bonos";
import { AvisoBloqueo } from "@/features/carrito/AvisoBloqueo";
import { useCarrito, type Bloqueo, type ItemCarrito } from "@/features/carrito/CarritoProvider";
import { SelectorCantidad } from "@/features/carrito/SelectorCantidad";
import { urlProducto } from "@/lib/urls";
import { formatoCOP } from "@/lib/formato";

type Grupo = { slug: string; nombre: string; ciudad: string; items: ItemCarrito[] };
type Escalones = (id: number) => Escalon[] | undefined;

// Bono estimado del carrito con los precios visibles (sin IVA). Es una guía:
// el valor final se calcula al entregar, con el precio acordado.
function bonoEstimado(items: ItemCarrito[], escalones: Escalones) {
  let total = 0;
  for (const it of items) {
    const { actual } = escalonPara(escalones(it.producto.id), it.cantidad);
    const { estado, valor } = it.producto.precio;
    if (it.disponible && actual && estado === "visible" && valor !== null) {
      total += Math.floor((valor * it.cantidad * actual.porcentaje_bp) / 10000);
    }
  }
  return total;
}

// Un grupo por distribuidora, en el orden en que aparecen.
function agrupar(items: ItemCarrito[]): Grupo[] {
  const grupos = new Map<string, Grupo>();
  for (const it of items) {
    const p = it.producto.proveedor;
    if (!grupos.has(p.slug)) grupos.set(p.slug, { ...p, items: [] });
    grupos.get(p.slug)!.items.push(it);
  }
  return [...grupos.values()];
}

// Suma solo lo que tiene precio visible; lo demás se cuenta aparte.
function totales(items: ItemCarrito[]) {
  let subtotal = 0;
  let total = 0;
  let sinPrecio = 0;
  for (const it of items) {
    if (!it.disponible) continue;
    const { estado, valor, valor_con_iva } = it.producto.precio;
    if (estado === "visible" && valor !== null && valor_con_iva !== null) {
      subtotal += valor * it.cantidad;
      total += valor_con_iva * it.cantidad;
    } else {
      sinPrecio++;
    }
  }
  return { subtotal, iva: total - subtotal, total, sinPrecio };
}

export function PaginaCarrito() {
  const carrito = useCarrito();
  const { modo, items, cargarDetalle } = carrito;
  const escalones = useEscalones((items ?? []).map((i) => i.producto.id));

  // El carrito del navegador solo tiene ids: aquí se piden nombre y precio.
  useEffect(() => {
    if (modo === "local") cargarDetalle();
  }, [modo, cargarDetalle]);

  if (modo === "no-permitido") {
    return (
      <Seccion>
        <EstadoVacio
          icono={Store}
          titulo="Esta cuenta no compra en la tienda"
          descripcion="El carrito es para ferreterías. Para comprar, ingresa con la cuenta de tu ferretería."
          accion={{ href: "/productos", texto: "Ver catálogo" }}
        />
      </Seccion>
    );
  }

  if (!carrito.listo || items === null) return <CargandoCarrito />;

  if (items.length === 0) {
    return (
      <Seccion>
        {carrito.errorCarga && <Alerta>{carrito.errorCarga}</Alerta>}
        <EstadoVacio
          icono={ShoppingCart}
          titulo="Tu carrito está vacío"
          descripcion="Agrega productos de uno o varios proveedores y envíalos en un solo pedido."
          accion={{ href: "/productos", texto: "Ver catálogo" }}
        />
      </Seccion>
    );
  }

  const grupos = agrupar(items);
  const resumen = totales(items);
  // "$ 0" confundiría: si nada tiene precio visible, el valor se define al
  // negociar; si nada está disponible, no hay nada que sumar.
  const monto = (v: number) =>
    resumen.total > 0 ? formatoCOP(v) : resumen.sinPrecio > 0 ? "Por definir" : "—";
  const noDisponibles = items.filter((i) => !i.disponible).length;
  const bono = bonoEstimado(items, escalones);

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_20rem] lg:items-start">
      <div className="flex flex-col gap-4">
        {carrito.quitadosPorNoDisponibles > 0 && (
          <Alerta tipo="aviso">
            {carrito.quitadosPorNoDisponibles === 1
              ? "Quitamos 1 producto que ya no está a la venta."
              : `Quitamos ${carrito.quitadosPorNoDisponibles} productos que ya no están a la venta.`}
          </Alerta>
        )}
        {grupos.map((g) => (
          <GrupoProveedor
            key={g.slug}
            grupo={g}
            escalones={escalones}
            bloqueo={carrito.bloqueos.find((b) => b.proveedor_slug === g.slug)}
          />
        ))}
        <BotonVaciar />
      </div>

      <aside className="rounded-xl bg-white p-5 shadow-xs lg:sticky lg:top-4" aria-label="Resumen del pedido">
        <h2 className="mb-3 text-lg font-bold text-zinc-900">Resumen</h2>
        <dl className="flex flex-col gap-1.5 text-sm">
          <div className="flex justify-between">
            <dt className="text-zinc-600">Subtotal</dt>
            <dd className="tabular-nums">{monto(resumen.subtotal)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-zinc-600">IVA</dt>
            <dd className="tabular-nums">{monto(resumen.iva)}</dd>
          </div>
          <div className="mt-1 flex justify-between border-t border-zinc-200 pt-2 text-base font-bold">
            <dt>Total estimado</dt>
            <dd className="tabular-nums">{monto(resumen.total)}</dd>
          </div>
        </dl>
        {bono > 0 && (
          <p className="mt-3 rounded-lg bg-marca px-3 py-2 text-sm font-semibold text-marca-contraste">
            Con este pedido ganas cerca de <span className="tabular-nums">{formatoCOP(bono)}</span> en bonos para tu
            próxima compra.
          </p>
        )}
        {resumen.sinPrecio > 0 && (
          <p className="mt-2 text-xs text-zinc-600">
            {resumen.sinPrecio === 1 ? "1 producto no tiene" : `${resumen.sinPrecio} productos no tienen`} precio visible: el
            valor final lo acuerdas con cada proveedor.
          </p>
        )}
        <div className="mt-5">
          {modo === "local" ? (
            <>
              <Link
                href="/registro?tipo=comprar&desde=%2Fcarrito"
                className="block rounded-lg bg-marca px-5 py-3 text-center text-sm font-bold text-marca-contraste hover:bg-marca-hover"
              >
                Crear mi cuenta para enviar el pedido
              </Link>
              <p className="mt-3 text-center text-sm text-zinc-600">
                ¿Ya tienes cuenta?{" "}
                <Link href="/ingresar?desde=%2Fcarrito" className="font-semibold text-marca-texto hover:underline">
                  Ingresar
                </Link>
              </p>
              <p className="mt-2 text-center text-xs text-zinc-500">Tu carrito se guarda al ingresar.</p>
            </>
          ) : (
            <>
              {noDisponibles > 0 && (
                <div className="mb-3">
                  <Alerta tipo="aviso">Quita los productos que ya no están disponibles para enviar tu pedido.</Alerta>
                </div>
              )}
              {carrito.bloqueos.length > 0 && (
                <div className="mb-3">
                  <Alerta tipo="aviso">
                    {carrito.bloqueos.length === 1
                      ? `Para enviar tu pedido, quita los productos de ${carrito.bloqueos[0].proveedor} o comunícate con ellos.`
                      : "Para enviar tu pedido, quita los productos de los proveedores marcados o comunícate con ellos."}
                  </Alerta>
                </div>
              )}
              {noDisponibles === 0 && carrito.bloqueos.length === 0 && (
                <Link
                  href="/carrito/enviar"
                  className="block rounded-lg bg-marca px-5 py-3 text-center text-sm font-bold text-marca-contraste hover:bg-marca-hover"
                >
                  Continuar con el pedido
                </Link>
              )}
              <p className="mt-2 text-center text-xs text-zinc-600">
                Cada proveedor recibe su parte y acuerda contigo el precio final.
              </p>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

function GrupoProveedor({ grupo, escalones, bloqueo }: { grupo: Grupo; escalones: Escalones; bloqueo?: Bloqueo }) {
  const { subtotal, sinPrecio } = totales(grupo.items);
  return (
    <Seccion>
      {bloqueo && (
        <div className="mb-3">
          <AvisoBloqueo bloqueo={bloqueo}>
            <QuitarGrupo grupo={grupo} />
          </AvisoBloqueo>
        </div>
      )}
      <header className="mb-3 flex items-baseline justify-between gap-3 border-b border-zinc-100 pb-3">
        <h2 className="font-bold text-zinc-900">
          <Link href={`/proveedores/${grupo.slug}`} className="hover:underline">
            {grupo.nombre}
          </Link>
          <span className="ml-2 text-sm font-normal text-zinc-600">{grupo.ciudad}</span>
        </h2>
        <span className="shrink-0 text-sm text-zinc-600">
          {grupo.items.length === 1 ? "1 producto" : `${grupo.items.length} productos`}
        </span>
      </header>
      <ul className="divide-y divide-zinc-100">
        {grupo.items.map((it) => (
          <FilaItem key={it.producto.id} item={it} escalones={escalones(it.producto.id)} />
        ))}
      </ul>
      {subtotal > 0 && (
        <p className="mt-3 text-right text-sm text-zinc-700">
          Subtotal con {grupo.nombre}: <strong className="tabular-nums">{formatoCOP(subtotal)}</strong> + IVA
          {sinPrecio > 0 && <span className="text-zinc-500"> (sin contar lo que está a convenir)</span>}
        </p>
      )}
    </Seccion>
  );
}

function FilaItem({ item, escalones }: { item: ItemCarrito; escalones: Escalon[] | undefined }) {
  const carrito = useCarrito();
  const [error, setError] = useState<string | null>(null);
  const p = item.producto;

  async function cambiar(n: number) {
    setError(await carrito.guardar(p, n));
  }
  async function quitar() {
    setError(await carrito.quitar(p.id));
  }

  return (
    <li className={`flex gap-3 py-3 ${item.disponible ? "" : "opacity-70"}`}>
      <div className="flex size-16 shrink-0 items-center justify-center rounded-md bg-zinc-50" aria-hidden="true">
        <Package className="size-7 text-zinc-300" strokeWidth={1.25} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <Link href={urlProducto(p)} className="line-clamp-2 text-sm font-semibold text-zinc-900 hover:underline">
            {p.nombre}
          </Link>
          <p className="text-xs text-zinc-600">
            {p.marca ? `${p.marca} · ` : ""}SKU {p.sku} · por {p.unidad_venta}
          </p>
          {item.disponible && <AvisoBono escalones={escalones} cantidad={item.cantidad} />}
          {!item.disponible && (
            <span className="mt-1 inline-block rounded-full bg-zinc-200 px-2 py-0.5 text-xs font-medium text-zinc-800">
              Ya no está disponible
            </span>
          )}
          {error && (
            <p role="alert" className="mt-1 text-xs text-red-700">
              {error}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-4 sm:flex-col sm:items-end sm:gap-2">
          {item.disponible ? (
            <>
              <PrecioLinea item={item} />
              <div className="flex items-center gap-3">
                <SelectorCantidad valor={item.cantidad} onCambiar={cambiar} etiqueta={p.nombre} />
                <button onClick={quitar} className="text-sm font-medium text-marca-texto hover:underline">
                  Quitar<span className="sr-only"> {p.nombre}</span>
                </button>
              </div>
            </>
          ) : (
            <button onClick={quitar} className="text-sm font-semibold text-marca-texto hover:underline">
              Quitar<span className="sr-only"> {p.nombre}</span>
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

function PrecioLinea({ item }: { item: ItemCarrito }) {
  const { estado, valor, iva_pct } = item.producto.precio;
  if (estado === "requiere_sesion") {
    return (
      <Link href="/ingresar?desde=%2Fcarrito" className="text-sm font-semibold text-marca-texto hover:underline">
        Ingresa para ver el precio
      </Link>
    );
  }
  if (estado !== "visible" || valor === null) {
    return <p className="text-sm font-semibold text-zinc-900">Precio a convenir</p>;
  }
  return (
    <div className="text-right">
      <p className="font-bold text-zinc-900 tabular-nums">{formatoCOP(valor * item.cantidad)}</p>
      <p className="text-xs text-zinc-600 tabular-nums">
        {formatoCOP(valor)} c/u{iva_pct > 0 ? ` + IVA ${iva_pct} %` : ""}
      </p>
    </div>
  );
}

// Quita del carrito los productos de una sucursal (la que tiene bloqueada a la ferretería).
function QuitarGrupo({ grupo }: { grupo: Grupo }) {
  const carrito = useCarrito();
  const [quitando, setQuitando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function quitarTodos() {
    setQuitando(true);
    setError(null);
    for (const it of grupo.items) {
      const err = await carrito.quitar(it.producto.id);
      if (err) {
        setError(err);
        break;
      }
    }
    setQuitando(false);
  }
  return (
    <>
      <button
        onClick={quitarTodos}
        disabled={quitando}
        className="font-semibold text-red-900 hover:underline disabled:opacity-60"
      >
        {quitando ? "Quitando…" : `Quitar sus productos del carrito`}
      </button>
      {error && <span className="text-red-700">{error}</span>}
    </>
  );
}

function BotonVaciar() {
  const carrito = useCarrito();
  const [confirmando, setConfirmando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!confirmando) {
    return (
      <button onClick={() => setConfirmando(true)} className="self-start text-sm font-medium text-zinc-600 hover:underline">
        Vaciar carrito
      </button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <span className="text-zinc-800">¿Quitar todos los productos del carrito?</span>
      <button
        onClick={async () => {
          const err = await carrito.vaciar();
          setError(err);
          if (!err) setConfirmando(false);
        }}
        className="font-semibold text-red-700 hover:underline"
      >
        Sí, vaciar
      </button>
      <button onClick={() => setConfirmando(false)} className="font-medium text-zinc-600 hover:underline">
        Cancelar
      </button>
      {error && <span className="text-red-700">{error}</span>}
    </div>
  );
}

function CargandoCarrito() {
  return (
    <div aria-label="Cargando carrito" className="grid gap-4 lg:grid-cols-[1fr_20rem]">
      <div className="flex flex-col gap-3 rounded-xl bg-white p-5">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex gap-3">
            <div className="size-16 animate-pulse rounded-md bg-zinc-100" />
            <div className="flex-1">
              <div className="mb-2 h-4 w-2/3 animate-pulse rounded bg-zinc-200" />
              <div className="h-3 w-1/3 animate-pulse rounded bg-zinc-100" />
            </div>
          </div>
        ))}
      </div>
      <div className="h-48 animate-pulse rounded-xl bg-white" />
    </div>
  );
}
