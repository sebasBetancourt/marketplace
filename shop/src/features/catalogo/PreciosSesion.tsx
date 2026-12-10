"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api/client";
import { llamar } from "@/lib/api/errores";
import type { PrecioCatalogo } from "@/lib/catalogo";
import { useSesion } from "@/lib/sesion";

type Estado =
  | { tipo: "cargando" }
  | { tipo: "listo"; precios: Map<number, PrecioCatalogo> }
  | { tipo: "error" };

const Contexto = createContext<Estado | null>(null);

// La página llega del servidor con la vista anónima (cacheable). Si hay sesión,
// este componente pide desde el navegador, en UNA sola llamada, los precios de
// los productos que dicen "requiere_sesion". La petición va con la cookie de
// la ferretería y nunca se cachea.
export function PreciosSesion({ ids, children }: { ids: number[]; children: ReactNode }) {
  const { estado: sesion } = useSesion();
  const clave = ids.join(",");
  const [estado, setEstado] = useState<{ clave: string; valor: Estado }>({ clave: "", valor: { tipo: "cargando" } });

  useEffect(() => {
    if (sesion !== "con-sesion" || clave === "") return;
    let vigente = true;
    llamar(api.GET("/catalogo/precios", { params: { query: { ids: clave } } }))
      .then((lista) => {
        if (!vigente) return;
        const precios = new Map(lista.map(({ id, ...precio }) => [id, precio]));
        setEstado({ clave, valor: { tipo: "listo", precios } });
      })
      .catch((e) => {
        if (!vigente) return;
        console.warn("No se pudieron cargar los precios", e);
        setEstado({ clave, valor: { tipo: "error" } });
      });
    return () => {
      vigente = false;
    };
  }, [sesion, clave]);

  // Mientras no llegue la respuesta de ESTOS ids, se considera cargando.
  const valor: Estado = estado.clave === clave ? estado.valor : { tipo: "cargando" };
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function usePreciosSesion() {
  return useContext(Contexto);
}
