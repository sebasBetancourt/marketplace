import type { Metadata } from "next";
import { PageHeader } from "@/components/PageHeader";

export const metadata: Metadata = { title: "Carrito" };

export default function CarritoPage() {
  return <PageHeader titulo="Carrito" descripcion="Sin sesión se guarda en este navegador. Para enviar el pedido necesitas una cuenta." />;
}
