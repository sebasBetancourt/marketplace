import type { Metadata } from "next";
import { PageHeader } from "@/components/PageHeader";

export const metadata: Metadata = { title: "Crear cuenta" };

export default function RegistroPage() {
  return <PageHeader titulo="Crear cuenta" descripcion="Registra tu ferretería para enviar pedidos." />;
}
