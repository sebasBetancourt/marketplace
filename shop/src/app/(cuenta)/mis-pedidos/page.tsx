import type { Metadata } from "next";
import { PageHeader } from "@/components/PageHeader";

export const metadata: Metadata = { title: "Mis pedidos" };

export default function MisPedidosPage() {
  return <PageHeader titulo="Mis pedidos" descripcion="Estado de tus pedidos por proveedor." />;
}
