"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api/client";
import type { components } from "@/lib/api/schema";
import { llamar } from "@/lib/api/errores";
import type { Escalon } from "@/features/bonos/textos";

export type SaldoBilletera = components["schemas"]["SaldoBilletera"];
export type MovimientoBilletera = components["schemas"]["MovimientoBilletera"];
export type BonoSubpedido = components["schemas"]["BonoSubpedido"];
export { escalonPara, porcentaje, type Escalon } from "@/features/bonos/textos";

// Escalones de bono de varios productos (público).
export function useEscalones(ids: number[]) {
  const clave = [...new Set(ids)].sort((a, b) => a - b).join(",");
  const [datos, setDatos] = useState<Record<string, Escalon[]>>({});
  useEffect(() => {
    if (!clave) return;
    let vigente = true;
    llamar(api.GET("/bonos/productos", { params: { query: { ids: clave } } }))
      .then((r) => vigente && setDatos(r.productos))
      .catch(() => {}); // sin bonos no se rompe el carrito
    return () => {
      vigente = false;
    };
  }, [clave]);
  return (id: number) => datos[String(id)];
}

// Billetera de la ferretería con sesión.
export function useBilletera(activo = true) {
  const [saldos, setSaldos] = useState<SaldoBilletera[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!activo) return;
    let vigente = true;
    llamar(api.GET("/billetera"))
      .then((r) => vigente && setSaldos(r.saldos))
      .catch((e: Error) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [activo]);
  return { saldos, error };
}
