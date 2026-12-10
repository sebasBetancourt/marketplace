import type { Metadata } from "next";
import { PageHeader } from "@/components/PageHeader";
import { ListaMisPedidos } from "@/features/pedidos/ListaMisPedidos";
import { SoloFerreteria } from "@/features/pedidos/SoloFerreteria";

export const metadata: Metadata = { title: "Mis pedidos", robots: { index: false } };

export default function MisPedidosPage() {
  return (
    <>
      <PageHeader titulo="Mis pedidos" descripcion="El estado de cada pedido con cada proveedor." />
      <SoloFerreteria desde="/mis-pedidos">
        <ListaMisPedidos />
      </SoloFerreteria>
    </>
  );
}
