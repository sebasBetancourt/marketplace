import type { Metadata } from "next";
import { PageHeader } from "@/components/PageHeader";
import { MiFerreteria } from "@/features/ferreteria/MiFerreteria";
import { SoloFerreteria } from "@/features/pedidos/SoloFerreteria";

export const metadata: Metadata = { title: "Mi ferretería", robots: { index: false } };

export default function MiFerreteriaPage() {
  return (
    <>
      <PageHeader titulo="Mi ferretería" descripcion="Tus datos para facturar y la ubicación de tu local." />
      <SoloFerreteria desde="/mi-ferreteria">
        <MiFerreteria />
      </SoloFerreteria>
    </>
  );
}
