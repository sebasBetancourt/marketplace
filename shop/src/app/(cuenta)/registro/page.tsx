import { Store } from "lucide-react";
import type { Metadata } from "next";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Seccion } from "@/components/Seccion";

export const metadata: Metadata = { title: "Registrar mi ferretería" };

// TODO: formulario de registro (la API ya tiene /auth/registro).
export default function RegistroPage() {
  return (
    <div className="mx-auto max-w-lg">
      <Seccion>
        <EstadoVacio
          icono={Store}
          titulo="Muy pronto podrás registrar tu ferretería"
          descripcion="Con tu cuenta verás los precios de los proveedores, armarás tu carrito y enviarás pedidos desde aquí."
          accion={{ href: "/productos", texto: "Ver catálogo" }}
        />
      </Seccion>
    </div>
  );
}
