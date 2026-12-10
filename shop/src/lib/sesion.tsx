"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { components } from "@/lib/api/schema";
import { api } from "@/lib/api/client";
import { esErrorApi, llamar } from "@/lib/api/errores";

export type Usuario = components["schemas"]["Usuario"];

type Estado = "cargando" | "con-sesion" | "sin-sesion";

type ValorSesion = {
  usuario: Usuario | null;
  estado: Estado;
  // Después de ingresar o registrarse, para no volver a preguntarle a la API.
  establecer: (u: Usuario) => void;
  cerrarSesion: () => Promise<void>;
};

const SesionContexto = createContext<ValorSesion | null>(null);

// La sesión se consulta desde el NAVEGADOR (por el rewrite /api), no desde el
// servidor de Next. Así la API ve la IP de cada ferretería y sus límites por IP
// funcionan; desde el servidor todas las peticiones tendrían la IP de Next.
// La cookie es HttpOnly: la única forma de saber si hay sesión es preguntar.
export function SesionProvider({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [estado, setEstado] = useState<Estado>("cargando");

  useEffect(() => {
    let vigente = true;
    llamar(api.GET("/auth/me"))
      .then((u) => {
        if (!vigente) return;
        setUsuario(u);
        setEstado("con-sesion");
      })
      .catch((e) => {
        if (!vigente) return;
        // Sin sesión o sin conexión: la tienda sigue funcionando como visitante.
        if (!esErrorApi(e, 401)) console.warn("No se pudo consultar la sesión", e);
        setUsuario(null);
        setEstado("sin-sesion");
      });
    return () => {
      vigente = false;
    };
  }, []);

  const establecer = useCallback((u: Usuario) => {
    setUsuario(u);
    setEstado("con-sesion");
  }, []);

  const cerrarSesion = useCallback(async () => {
    try {
      await llamar(api.POST("/auth/logout"));
    } finally {
      // Pase lo que pase en la API, en este navegador la sesión se acaba.
      setUsuario(null);
      setEstado("sin-sesion");
    }
  }, []);

  const valor = useMemo(() => ({ usuario, estado, establecer, cerrarSesion }), [usuario, estado, establecer, cerrarSesion]);
  return <SesionContexto.Provider value={valor}>{children}</SesionContexto.Provider>;
}

export function useSesion() {
  const valor = useContext(SesionContexto);
  if (!valor) throw new Error("useSesion se usó fuera de SesionProvider");
  return valor;
}
