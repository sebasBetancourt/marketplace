"use client";

import { Gift } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Seccion } from "@/components/Seccion";
import { Alerta } from "@/components/ui/Alerta";
import { useBilletera, type MovimientoBilletera } from "@/features/bonos/bonos";
import { api } from "@/lib/api/client";
import { llamar } from "@/lib/api/errores";
import { formatoFecha, formatoFechaHora } from "@/lib/fecha";
import { formatoCOP } from "@/lib/formato";

const textoTipo: Record<MovimientoBilletera["tipo"], string> = {
  abono: "Bono ganado",
  uso: "Usado en un pedido",
  devolucion: "Devuelto a tu billetera",
  vencimiento: "Venció",
  ajuste: "Ajuste del proveedor",
};

const porPagina = 30;

export function MiBilletera() {
  const { saldos, error } = useBilletera();
  const [movimientos, setMovimientos] = useState<MovimientoBilletera[] | null>(null);
  const [pagina, setPagina] = useState(1);
  const [hayMas, setHayMas] = useState(false);

  useEffect(() => {
    let vigente = true;
    llamar(api.GET("/billetera/movimientos", { params: { query: { pagina, por_pagina: porPagina } } }))
      .then((r) => {
        if (!vigente) return;
        setMovimientos((m) => (pagina === 1 ? r.movimientos : [...(m ?? []), ...r.movimientos]));
        setHayMas(r.movimientos.length === porPagina);
      })
      .catch(() => vigente && setMovimientos((m) => m ?? []));
    return () => {
      vigente = false;
    };
  }, [pagina]);

  if (error) return <Alerta>{error}</Alerta>;
  if (!saldos) return <div aria-label="Cargando" className="h-48 animate-pulse rounded-xl bg-white" />;

  if (saldos.length === 0) {
    return (
      <Seccion>
        <EstadoVacio
          icono={Gift}
          titulo="Todavía no tienes bonos"
          descripcion="Algunos proveedores dan bono cuando compras cierta cantidad de un producto; el carrito te avisa. Lo que ganes queda aquí para tu próximo pedido."
          accion={{ href: "/productos", texto: "Ver catálogo" }}
        />
      </Seccion>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {saldos.map((s) => (
          <li key={s.proveedor_slug} className="flex flex-col rounded-xl border border-zinc-200 bg-white p-5">
            <p className="text-sm text-zinc-600">
              Con{" "}
              <Link href={`/proveedores/${s.proveedor_slug}`} className="font-semibold text-zinc-900 hover:underline">
                {s.proveedor_nombre}
              </Link>
            </p>
            <p className="mt-1 text-3xl font-extrabold text-zinc-900 tabular-nums">{formatoCOP(s.saldo)}</p>
            <p className="text-sm text-zinc-600">disponibles para tu próximo pedido</p>
            {s.por_vencer > 0 && s.proximo_vencimiento && (
              <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950">
                {formatoCOP(s.por_vencer)} vencen pronto (desde el {formatoFecha(s.proximo_vencimiento)}).
              </p>
            )}
            {(s.pendiente > 0 || s.pendiente_sin_precio > 0) && (
              <p className="mt-3 flex items-start gap-2 rounded-lg bg-marca px-3 py-2 text-sm text-marca-contraste">
                <Gift className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>
                  {s.pendiente > 0 ? (
                    <>
                      <strong className="tabular-nums">{formatoCOP(s.pendiente)}</strong> más por ganar
                    </>
                  ) : (
                    "Tienes bonos por ganar"
                  )}{" "}
                  cuando te entreguen tus pedidos abiertos
                  {s.pendiente_sin_precio > 0 && " (parte depende del precio que acuerdes)"}.
                </span>
              </p>
            )}
            {s.saldo > 0 && (
              <Link
                href={`/proveedores/${s.proveedor_slug}`}
                className="mt-4 inline-block self-start text-sm font-semibold text-marca-texto hover:underline"
              >
                Comprar con este proveedor
              </Link>
            )}
          </li>
        ))}
      </ul>

      <Seccion titulo="Historial">
        {movimientos === null ? (
          <div aria-label="Cargando historial" className="h-24 animate-pulse rounded bg-zinc-100" />
        ) : movimientos.length === 0 ? (
          <p className="text-sm text-zinc-600">Aún no hay movimientos.</p>
        ) : (
          <>
            <ul className="divide-y divide-zinc-100">
              {movimientos.map((m) => (
                <li key={m.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-zinc-900">
                      {textoTipo[m.tipo]}
                      {m.pedido_id !== null && (
                        <>
                          {" · "}
                          <Link href={`/mis-pedidos/${m.pedido_id}`} className="text-marca-texto hover:underline">
                            Pedido #{m.pedido_id}
                          </Link>
                        </>
                      )}
                    </p>
                    <p className="text-xs text-zinc-600">
                      {m.proveedor_nombre} · {formatoFechaHora(m.creado_en)}
                      {m.tipo === "abono" && m.vence_en && ` · vence el ${formatoFecha(m.vence_en)}`}
                    </p>
                    {m.nota && m.tipo === "ajuste" && <p className="text-xs text-zinc-700">{m.nota}</p>}
                  </div>
                  <p className={`font-semibold tabular-nums ${m.monto > 0 ? "text-green-800" : "text-zinc-900"}`}>
                    {m.monto > 0 ? "+" : "−"}
                    {formatoCOP(Math.abs(m.monto))}
                  </p>
                </li>
              ))}
            </ul>
            {hayMas && (
              <button
                onClick={() => setPagina((p) => p + 1)}
                className="mt-3 text-sm font-semibold text-marca-texto hover:underline"
              >
                Ver más
              </button>
            )}
          </>
        )}
      </Seccion>
    </div>
  );
}
