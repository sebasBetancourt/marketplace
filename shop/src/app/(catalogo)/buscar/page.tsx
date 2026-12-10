import { SearchX } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Migas } from "@/components/Migas";
import { PageHeader } from "@/components/PageHeader";
import { Seccion } from "@/components/Seccion";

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
  const termino = typeof q === "string" ? q.trim().slice(0, 100) : "";
  return (
    <>
      <Migas items={[{ texto: "Buscar" }]} />
      <PageHeader titulo={termino ? `Resultados para “${termino}”` : "Buscar productos"} />
      <Seccion>
        {termino ? (
          <EstadoVacio
            icono={SearchX}
            titulo={`No encontramos productos para “${termino}”`}
            descripcion="Revisa cómo está escrito, prueba con menos palabras o busca por la medida (por ejemplo: tornillo 6x1)."
            accion={{ href: "/productos", texto: "Ver todo el catálogo" }}
          />
        ) : (
          <EstadoVacio
            icono={SearchX}
            titulo="¿Qué estás buscando?"
            descripcion="Escribe en el buscador de arriba un producto, una marca o una referencia."
          />
        )}
      </Seccion>
    </>
  );
}
