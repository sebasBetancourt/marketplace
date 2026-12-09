import type { Metadata } from "next";
import { PageHeader } from "@/components/PageHeader";

export const metadata: Metadata = { title: "Catálogo" };

export default function ProductosPage() {
  return <PageHeader titulo="Catálogo" descripcion="Productos de todos los proveedores, por categoría. Precios según lo que decida cada proveedor." />;
}
