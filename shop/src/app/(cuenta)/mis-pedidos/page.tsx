import { ClipboardList } from "lucide-react";
import type { Metadata } from "next";
import { EstadoVacio } from "@/components/EstadoVacio";
import { PageHeader } from "@/components/PageHeader";
import { Seccion } from "@/components/Seccion";

export const metadata: Metadata = { title: "Mis pedidos" };

export default function MisPedidosPage() {
  return (
    <>
      <PageHeader titulo="Mis pedidos" />
      <Seccion>
        <EstadoVacio
          icono={ClipboardList}
          titulo="Aún no has hecho pedidos"
          descripcion="Cuando envíes un pedido, aquí verás en qué estado va con cada proveedor."
          accion={{ href: "/productos", texto: "Ver catálogo" }}
        />
      </Seccion>
    </>
  );
}
