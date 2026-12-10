import { SearchX } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Migas } from "@/components/Migas";
import { PageHeader } from "@/components/PageHeader";
import { Seccion } from "@/components/Seccion";
import { CargandoProductos } from "@/features/catalogo/CargandoProductos";
import { ResultadosCatalogo } from "@/features/catalogo/ResultadosCatalogo";
import { paginaDesde } from "@/lib/catalogo";

// Los resultados de búsqueda no se indexan: Google ya tiene las categorías y las fichas.
export const metadata: Metadata = { title: "Buscar", robots: { index: false, follow: true } };

export default function BuscarPage({ searchParams }: PageProps<"/buscar">) {
  return (
    <Suspense fallback={<PageHeader titulo="Buscando…" />}>
      <Resultados searchParams={searchParams} />
    </Suspense>
  );
}

async function Resultados({ searchParams }: Pick<PageProps<"/buscar">, "searchParams">) {
  const { q, pagina } = await searchParams;
  const termino = typeof q === "string" ? q.trim().replace(/\s+/g, " ").slice(0, 100) : "";
  return (
    <>
      <Migas items={[{ texto: "Buscar" }]} />
      <PageHeader titulo={termino ? `Resultados para “${termino}”` : "Buscar productos"} />
      <Seccion>
        {termino ? (
          <Suspense key={termino} fallback={<CargandoProductos />}>
            <ResultadosCatalogo
              filtro={{ q: termino, orden: "relevancia", pagina: paginaDesde(pagina) }}
              ruta="/buscar"
              conservar={{ q: termino }}
              vacio={
                <EstadoVacio
                  icono={SearchX}
                  titulo={`No encontramos productos para “${termino}”`}
                  descripcion="Revisa cómo está escrito, prueba con menos palabras o busca por la medida (por ejemplo: tornillo 6x1)."
                  accion={{ href: "/productos", texto: "Ver todo el catálogo" }}
                />
              }
            />
          </Suspense>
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
