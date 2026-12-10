"use client";

import { LogIn, Store } from "lucide-react";
import type { ReactNode } from "react";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Seccion } from "@/components/Seccion";
import { useSesion } from "@/lib/sesion";

// Muestra el contenido solo a una ferretería con sesión. La API igual valida
// el permiso: esto es para que la persona sepa qué hacer.
export function SoloFerreteria({ desde, children }: { desde: string; children: ReactNode }) {
  const { usuario, estado } = useSesion();
  if (estado === "cargando") {
    return <div aria-label="Cargando" className="h-48 animate-pulse rounded-xl bg-white" />;
  }
  if (!usuario) {
    return (
      <Seccion>
        <EstadoVacio
          icono={LogIn}
          titulo="Ingresa para ver tus pedidos"
          descripcion="Tus pedidos quedan guardados en tu cuenta de ferretería."
          accion={{ href: `/ingresar?desde=${encodeURIComponent(desde)}`, texto: "Ingresar" }}
        />
      </Seccion>
    );
  }
  if (usuario.rol !== "cliente") {
    return (
      <Seccion>
        <EstadoVacio
          icono={Store}
          titulo="Esta cuenta no compra en la tienda"
          descripcion="Los pedidos son de las ferreterías. Ingresa con la cuenta de tu ferretería."
          accion={{ href: "/productos", texto: "Ver catálogo" }}
        />
      </Seccion>
    );
  }
  return <>{children}</>;
}
