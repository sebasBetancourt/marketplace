"use client";

import Link from "next/link";
import { usePreciosSesion } from "@/features/catalogo/PreciosSesion";
import type { PrecioCatalogo } from "@/lib/catalogo";
import { formatoCOP } from "@/lib/formato";
import { useSesion } from "@/lib/sesion";

type Props = {
  id: number;
  // La vista anónima que vino del servidor.
  precio: PrecioCatalogo;
  // A dónde volver después de ingresar.
  desde: string;
  tamano?: "tarjeta" | "ficha";
};

// Precio según la visibilidad de la distribuidora y la sesión. Nunca muestra
// un precio vacío o en cero: mientras carga, bloques grises.
export function Precio({ id, precio, desde, tamano = "tarjeta" }: Props) {
  const { estado: sesion } = useSesion();
  const preciosSesion = usePreciosSesion();
  const grande = tamano === "ficha";

  let efectivo: PrecioCatalogo | "cargando" | "error" = precio;
  if (precio.estado === "requiere_sesion" && sesion !== "sin-sesion") {
    if (sesion === "cargando" || !preciosSesion || preciosSesion.tipo === "cargando") efectivo = "cargando";
    else if (preciosSesion.tipo === "error") efectivo = "error";
    // Si la API ya no lo devuelve (lo retiraron hace un momento), queda "a convenir".
    else efectivo = preciosSesion.precios.get(id) ?? { ...precio, estado: "a_negociar" };
  }

  if (efectivo === "cargando") {
    return (
      <div aria-label="Cargando precio" className="flex flex-col gap-1.5">
        <div className={`animate-pulse rounded bg-zinc-200 ${grande ? "h-8 w-40" : "h-6 w-24"}`} />
        <div className="h-3 w-14 animate-pulse rounded bg-zinc-100" />
      </div>
    );
  }

  if (efectivo === "error") {
    return <p className="text-sm text-zinc-600">No pudimos cargar el precio. Recarga la página.</p>;
  }

  if (efectivo.estado === "requiere_sesion") {
    return (
      <Link
        href={`/ingresar?desde=${encodeURIComponent(desde)}`}
        className={`font-semibold text-marca-texto hover:underline ${grande ? "text-base" : "text-sm"}`}
      >
        Ingresa para ver el precio
      </Link>
    );
  }

  if (efectivo.estado === "a_negociar" || efectivo.valor === null || efectivo.valor_con_iva === null) {
    return (
      <div>
        <p className={`font-bold text-zinc-900 ${grande ? "text-xl" : "text-sm"}`}>Precio a convenir</p>
        {grande && <p className="text-xs text-zinc-600">Lo acuerdas con el proveedor al hacer tu pedido.</p>}
      </div>
    );
  }

  return (
    <div>
      <p className={`font-bold text-zinc-900 tabular-nums ${grande ? "text-3xl" : "text-xl"}`}>
        {formatoCOP(efectivo.valor)}
      </p>
      {efectivo.iva_pct > 0 ? (
        <p className="text-xs text-zinc-600">
          + IVA {efectivo.iva_pct} %{grande && <> · Total con IVA: {formatoCOP(efectivo.valor_con_iva)}</>}
        </p>
      ) : (
        grande && <p className="text-xs text-zinc-600">No lleva IVA</p>
      )}
    </div>
  );
}
