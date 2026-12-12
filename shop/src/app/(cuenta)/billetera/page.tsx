import type { Metadata } from "next";
import { PageHeader } from "@/components/PageHeader";
import { MiBilletera } from "@/features/bonos/MiBilletera";
import { SoloFerreteria } from "@/features/pedidos/SoloFerreteria";

export const metadata: Metadata = { title: "Mi billetera", robots: { index: false } };

export default function BilleteraPage() {
  return (
    <>
      <PageHeader titulo="Mi billetera" descripcion="Tus bonos con cada proveedor, para usar en tu próximo pedido." />
      <SoloFerreteria desde="/billetera">
        <MiBilletera />
      </SoloFerreteria>
    </>
  );
}
