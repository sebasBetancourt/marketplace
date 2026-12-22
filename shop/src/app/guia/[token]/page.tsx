import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { GuiaPublica } from "@/features/despachos/GuiaPublica";

// Pública, para quien reparte sin cuenta (docs/plan-fase4-despacho.md, D5b). Sin índice:
// el enlace lleva un token y no debe salir en buscadores.
export const metadata: Metadata = { title: "Guía de despacho", robots: { index: false, follow: false } };

type Ruta = PageProps<"/guia/[token]">;

export default function GuiaPublicaPage({ params }: Ruta) {
  return (
    <Suspense fallback={<div aria-label="Cargando guía" className="h-64 animate-pulse rounded-xl bg-white" />}>
      <Contenido params={params} />
    </Suspense>
  );
}

async function Contenido({ params }: Pick<Ruta, "params">) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) notFound();
  return <GuiaPublica token={token} />;
}
