import type { Metadata } from "next";
import { PageHeader } from "@/components/PageHeader";

export const metadata: Metadata = { title: "Ingresar" };

export default function IngresarPage() {
  return <PageHeader titulo="Ingresar" descripcion="Con tu email o tu número de celular." />;
}
