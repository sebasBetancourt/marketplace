import { MapPinOff } from "lucide-react";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Seccion } from "@/components/Seccion";

export default function NotFound() {
  return (
    <Seccion>
      <EstadoVacio
        icono={MapPinOff}
        titulo="No encontramos esta página"
        descripcion="El enlace puede estar mal escrito o la página ya no existe."
        accion={{ href: "/productos", texto: "Ir al catálogo" }}
      />
    </Seccion>
  );
}
