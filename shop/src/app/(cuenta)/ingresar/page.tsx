import { CircleUserRound } from "lucide-react";
import type { Metadata } from "next";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Seccion } from "@/components/Seccion";

export const metadata: Metadata = { title: "Ingresar" };

// TODO: formulario de login con email o celular (la API ya tiene /auth/login con canal "tienda").
export default function IngresarPage() {
  return (
    <div className="mx-auto max-w-lg">
      <Seccion>
        <EstadoVacio
          icono={CircleUserRound}
          titulo="Muy pronto podrás ingresar aquí"
          descripcion="Estamos terminando el ingreso para ferreterías. Podrás entrar con tu email o tu número de celular."
          accion={{ href: "/productos", texto: "Ver catálogo" }}
        />
      </Seccion>
    </div>
  );
}
