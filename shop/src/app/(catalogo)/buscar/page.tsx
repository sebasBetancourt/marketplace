import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/PageHeader";

export const metadata: Metadata = { title: "Buscar" };

export default function BuscarPage({ searchParams }: PageProps<"/buscar">) {
  return (
    <Suspense fallback={<PageHeader titulo="Buscando…" />}>
      <Resultados searchParams={searchParams} />
    </Suspense>
  );
}

async function Resultados({ searchParams }: Pick<PageProps<"/buscar">, "searchParams">) {
  const { q } = await searchParams;
  const termino = typeof q === "string" ? q : "";
  return (
    <PageHeader
      titulo={termino ? `Resultados para "${termino}"` : "Buscar"}
      descripcion="Búsqueda en todos los catálogos (por ejemplo: tornillo drywall 6x1)."
    />
  );
}
