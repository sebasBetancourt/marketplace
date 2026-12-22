import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Migas } from "@/components/Migas";
import { PageHeader } from "@/components/PageHeader";
import { MiGuia } from "@/features/despachos/MiGuia";
import { SoloFerreteria } from "@/features/pedidos/SoloFerreteria";

export const metadata: Metadata = { title: "Guía de despacho", robots: { index: false } };

type Ruta = PageProps<"/mis-pedidos/guias/[id]">;

export default function GuiaPage({ params }: Ruta) {
  return (
    <Suspense fallback={<PageHeader titulo="Guía de despacho" />}>
      <Contenido params={params} />
    </Suspense>
  );
}

async function Contenido({ params }: Pick<Ruta, "params">) {
  const { id } = await params;
  const numero = Number(id);
  if (!Number.isInteger(numero) || numero <= 0) notFound();
  return (
    <>
      <div className="print:hidden">
        <Migas items={[{ href: "/mis-pedidos", texto: "Mis pedidos" }, { texto: "Guía de despacho" }]} />
        <PageHeader titulo="Guía de despacho" />
      </div>
      <SoloFerreteria desde={`/mis-pedidos/guias/${numero}`}>
        <MiGuia id={numero} />
      </SoloFerreteria>
    </>
  );
}
