import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Migas } from "@/components/Migas";
import { PageHeader } from "@/components/PageHeader";
import { DetalleMiPedido } from "@/features/pedidos/DetalleMiPedido";
import { SoloFerreteria } from "@/features/pedidos/SoloFerreteria";

export const metadata: Metadata = { title: "Pedido", robots: { index: false } };

type Ruta = PageProps<"/mis-pedidos/[id]">;

export default function PedidoPage({ params, searchParams }: Ruta) {
  return (
    <Suspense fallback={<PageHeader titulo="Pedido" />}>
      <Contenido params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Contenido({ params, searchParams }: Ruta) {
  const { id } = await params;
  const { enviado } = await searchParams;
  const numero = Number(id);
  if (!Number.isInteger(numero) || numero <= 0) notFound();
  return (
    <>
      <Migas items={[{ href: "/mis-pedidos", texto: "Mis pedidos" }, { texto: `Pedido #${numero}` }]} />
      <PageHeader titulo={`Pedido #${numero}`} />
      <SoloFerreteria desde={`/mis-pedidos/${numero}`}>
        <DetalleMiPedido id={numero} recienEnviado={enviado === "1"} />
      </SoloFerreteria>
    </>
  );
}
