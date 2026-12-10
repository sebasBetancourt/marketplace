"use client";

import { CircleCheck, ClipboardX, MessageCircle } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Seccion } from "@/components/Seccion";
import { Alerta } from "@/components/ui/Alerta";
import { estados, InsigniaEstado } from "@/features/pedidos/estados";
import type { components } from "@/lib/api/schema";
import { api } from "@/lib/api/client";
import { esErrorApi, llamar } from "@/lib/api/errores";
import { formatoFechaHora } from "@/lib/fecha";
import { formatoCOP } from "@/lib/formato";

type PedidoCliente = components["schemas"]["PedidoCliente"];
type SubpedidoCliente = components["schemas"]["SubpedidoCliente"];

export function DetalleMiPedido({ id, recienEnviado }: { id: number; recienEnviado: boolean }) {
  const [pedido, setPedido] = useState<PedidoCliente | null>(null);
  const [error, setError] = useState<{ noExiste: boolean; mensaje: string } | null>(null);

  const cargar = useCallback(async () => {
    try {
      setPedido(await llamar(api.GET("/pedidos/mios/{id}", { params: { path: { id } } })));
      setError(null);
    } catch (e) {
      setError({ noExiste: esErrorApi(e, 404), mensaje: e instanceof Error ? e.message : "No pudimos cargar el pedido." });
    }
  }, [id]);

  useEffect(() => {
    let vigente = true;
    llamar(api.GET("/pedidos/mios/{id}", { params: { path: { id } } }))
      .then((p) => vigente && setPedido(p))
      .catch(
        (e) =>
          vigente &&
          setError({ noExiste: esErrorApi(e, 404), mensaje: e instanceof Error ? e.message : "No pudimos cargar el pedido." }),
      );
    return () => {
      vigente = false;
    };
  }, [id]);

  if (error?.noExiste) {
    return (
      <Seccion>
        <EstadoVacio
          icono={ClipboardX}
          titulo="No encontramos este pedido"
          descripcion="Puede que el enlace esté incompleto o que el pedido sea de otra cuenta."
          accion={{ href: "/mis-pedidos", texto: "Ver mis pedidos" }}
        />
      </Seccion>
    );
  }
  if (error && !pedido) return <Alerta>{error.mensaje}</Alerta>;
  if (!pedido) return <div aria-label="Cargando pedido" className="h-64 animate-pulse rounded-xl bg-white" />;

  return (
    <div className="flex flex-col gap-4">
      {recienEnviado && (
        <div role="status" className="flex items-start gap-3 rounded-xl border border-green-300 bg-green-50 p-4 text-green-950">
          <CircleCheck className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">¡Pedido enviado!</p>
            <p className="text-sm">
              {pedido.subpedidos.length === 1
                ? "El proveedor ya lo recibió."
                : `Lo recibieron los ${pedido.subpedidos.length} proveedores.`}{" "}
              Aquí verás cuando lo revisen y confirmen.
            </p>
          </div>
        </div>
      )}
      <Seccion>
        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-zinc-600">Enviado</dt>
            <dd className="font-medium">{formatoFechaHora(pedido.creado_en)}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-zinc-600">Entrega en</dt>
            <dd className="font-medium">{pedido.direccion_entrega}</dd>
          </div>
          {pedido.notas && (
            <div className="sm:col-span-3">
              <dt className="text-zinc-600">Notas</dt>
              <dd className="whitespace-pre-line">{pedido.notas}</dd>
            </div>
          )}
        </dl>
      </Seccion>
      {pedido.subpedidos.map((s) => (
        <Subpedido key={s.id} pedidoId={pedido.id} sub={s} alCambiar={cargar} />
      ))}
    </div>
  );
}

function Subpedido({ pedidoId, sub, alCambiar }: { pedidoId: number; sub: SubpedidoCliente; alCambiar: () => Promise<void> }) {
  let subtotal = 0;
  let total = 0;
  let aConvenir = 0;
  for (const it of sub.items) {
    if (it.precio === null) {
      aConvenir++;
      continue;
    }
    subtotal += it.precio * it.cantidad;
    // IVA redondeado por unidad, igual que la API (valor_con_iva).
    total += (it.precio + Math.round((it.precio * it.iva_pct) / 100)) * it.cantidad;
  }
  const whatsapp = sub.proveedor.whatsapp?.replace(/\D/g, "");
  const mensaje = encodeURIComponent(`Hola, te escribo por el pedido #${pedidoId} que te envié por S.T.A.R.`);

  return (
    <Seccion>
      <header className="mb-3 flex flex-wrap items-start justify-between gap-3 border-b border-zinc-100 pb-3">
        <div>
          <h2 className="font-bold text-zinc-900">
            <Link href={`/proveedores/${sub.proveedor.slug}`} className="hover:underline">
              {sub.proveedor.nombre}
            </Link>
            <span className="ml-2 text-sm font-normal text-zinc-600">{sub.proveedor.ciudad}</span>
          </h2>
          <p className="mt-1 text-sm text-zinc-600">{estados[sub.estado].explicacion}</p>
          {sub.motivo_estado && (sub.estado === "rechazado" || sub.estado === "cancelado") && (
            <p className="mt-1 text-sm text-zinc-800">Motivo: {sub.motivo_estado}</p>
          )}
        </div>
        <InsigniaEstado estado={sub.estado} />
      </header>

      <ul className="divide-y divide-zinc-100">
        {sub.items.map((it) => (
          <li key={it.producto_id} className="flex flex-wrap items-baseline justify-between gap-2 py-2.5 text-sm">
            <div className="min-w-0">
              <p className="font-medium text-zinc-900">{it.nombre}</p>
              <p className="text-xs text-zinc-600">
                SKU {it.sku} · {it.cantidad} × {it.unidad_venta}
              </p>
            </div>
            <div className="text-right">
              {it.precio === null ? (
                <p className="font-semibold">A convenir</p>
              ) : (
                <>
                  <p className="font-semibold tabular-nums">{formatoCOP(it.precio * it.cantidad)}</p>
                  <p className="text-xs text-zinc-600 tabular-nums">
                    {formatoCOP(it.precio)} c/u{it.iva_pct > 0 ? ` + IVA ${it.iva_pct} %` : ""}
                    {it.acordado && " · acordado"}
                  </p>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>

      <div className="mt-3 flex flex-col gap-1 border-t border-zinc-100 pt-3 text-sm sm:items-end">
        {subtotal > 0 && (
          <p>
            Total con IVA: <strong className="tabular-nums">{formatoCOP(total)}</strong>
            <span className="text-zinc-600"> ({formatoCOP(subtotal)} + IVA)</span>
          </p>
        )}
        {aConvenir > 0 && (
          <p className="text-zinc-600">
            {aConvenir === 1 ? "1 producto a convenir" : `${aConvenir} productos a convenir`} con el proveedor.
          </p>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-4">
        {whatsapp && (
          <a
            href={`https://wa.me/${whatsapp}?text=${mensaje}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-400 px-4 py-2 text-sm font-semibold hover:border-zinc-600"
          >
            <MessageCircle className="size-4" aria-hidden="true" /> Escribir por WhatsApp
          </a>
        )}
        {sub.puede_cancelar && <Cancelar subpedidoId={sub.id} alCancelar={alCambiar} />}
      </div>

      <details className="mt-4 text-sm">
        <summary className="cursor-pointer font-medium text-zinc-700">Historial</summary>
        <ol className="mt-2 flex flex-col gap-1.5 border-l-2 border-zinc-200 pl-4">
          {sub.eventos.map((e, i) => (
            <li key={i}>
              <span className="font-medium">{estados[e.estado_nuevo].texto}</span>
              <span className="text-zinc-600"> · {formatoFechaHora(e.creado_en)}</span>
              {e.nota && <p className="text-zinc-700">{e.nota}</p>}
            </li>
          ))}
        </ol>
      </details>
    </Seccion>
  );
}

function Cancelar({ subpedidoId, alCancelar }: { subpedidoId: number; alCancelar: () => Promise<void> }) {
  const [abierto, setAbierto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!abierto) {
    return (
      <button onClick={() => setAbierto(true)} className="text-sm font-medium text-zinc-600 hover:underline">
        Cancelar este pedido
      </button>
    );
  }

  async function cancelar() {
    setEnviando(true);
    setError(null);
    try {
      await llamar(api.POST("/pedidos/mios/subpedidos/{id}/cancelar", { params: { path: { id: subpedidoId } }, body: { motivo } }));
      await alCancelar();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos cancelar el pedido.");
      setEnviando(false);
    }
  }

  return (
    <div className="flex w-full flex-col gap-2 rounded-lg border border-zinc-200 p-3">
      <label className="text-sm font-medium text-zinc-800" htmlFor={`motivo-${subpedidoId}`}>
        ¿Por qué lo cancelas? <span className="font-normal text-zinc-500">(opcional)</span>
      </label>
      <input
        id={`motivo-${subpedidoId}`}
        value={motivo}
        onChange={(e) => setMotivo(e.target.value)}
        maxLength={500}
        className="rounded-lg border border-zinc-400 px-3 py-2 text-sm outline-none focus:border-tinta focus:ring-2 focus:ring-marca/60"
      />
      {error && <p className="text-sm text-red-700">{error}</p>}
      <div className="flex gap-3">
        <button
          onClick={cancelar}
          disabled={enviando}
          className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60"
        >
          {enviando ? "Un momento…" : "Sí, cancelar"}
        </button>
        <button onClick={() => setAbierto(false)} className="text-sm font-medium text-zinc-600 hover:underline">
          No, mantenerlo
        </button>
      </div>
    </div>
  );
}
