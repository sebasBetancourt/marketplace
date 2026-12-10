import { PackageSearch } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Migas } from "@/components/Migas";
import { PageHeader } from "@/components/PageHeader";
import { Pildora } from "@/components/Pildora";
import { PildorasCategorias } from "@/components/PildorasCategorias";
import { Seccion } from "@/components/Seccion";
import { CargandoProductos } from "@/features/catalogo/CargandoProductos";
import { ResultadosCatalogo } from "@/features/catalogo/ResultadosCatalogo";
import { paginaDesde } from "@/lib/catalogo";
import { obtenerCategorias, subcategorias, type Categoria } from "@/lib/categorias";

type Ruta = PageProps<"/categorias/[slug]">;

async function buscar(slug: string): Promise<{ categoria: Categoria; padre?: Categoria; todas: Categoria[] } | null> {
  const todas = await obtenerCategorias();
  const categoria = todas.find((c) => c.slug === slug);
  if (!categoria) return null;
  const padre = categoria.padre_id ? todas.find((c) => c.id === categoria.padre_id) : undefined;
  return { categoria, padre, todas };
}

// Título y descripción con el nombre real: son las páginas que indexa Google.
export async function generateMetadata({ params }: Ruta): Promise<Metadata> {
  const { slug } = await params;
  const encontrada = await buscar(slug);
  if (!encontrada) return { title: "Categoría no encontrada" };
  const { categoria, padre } = encontrada;
  const nombre = padre ? `${categoria.nombre} · ${padre.nombre}` : categoria.nombre;
  return {
    title: nombre,
    description: `${categoria.nombre} al por mayor para ferreterías: compara los productos de todos los proveedores y pide en un solo lugar.`,
  };
}

export default function CategoriaPage({ params, searchParams }: Ruta) {
  return (
    <Suspense fallback={<PageHeader titulo="Cargando categoría…" />}>
      <ContenidoCategoria params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function ContenidoCategoria({ params, searchParams }: Ruta) {
  const { slug } = await params;
  const encontrada = await buscar(slug);
  // Una categoría inexistente o desactivada responde "no encontrada".
  if (!encontrada) notFound();
  const { categoria, padre, todas } = encontrada;

  // En una principal se muestran sus subcategorías; en una subcategoría, sus hermanas.
  const principal = padre ?? categoria;
  const hijas = subcategorias(todas, principal.id);

  return (
    <>
      <Migas
        items={[
          { href: "/productos", texto: "Catálogo" },
          ...(padre ? [{ href: `/categorias/${padre.slug}`, texto: padre.nombre }] : []),
          { texto: categoria.nombre },
        ]}
      />
      <PageHeader titulo={categoria.nombre} />
      <Seccion>
        <div className="mb-3">
          <PildorasCategorias conTodo activa={principal.slug} />
        </div>
        {hijas.length > 0 && (
          <div className="mb-2 flex gap-2 overflow-x-auto border-t border-zinc-100 pt-3 pb-1">
            <Pildora href={`/categorias/${principal.slug}`} texto={`Todo en ${principal.nombre}`} activa={!padre} />
            {hijas.map((h) => (
              <Pildora key={h.id} href={`/categorias/${h.slug}`} texto={h.nombre} activa={h.id === categoria.id} />
            ))}
          </div>
        )}
        <div className="mt-4">
          {/* Una categoría principal incluye los productos de sus subcategorías. */}
          <Suspense fallback={<CargandoProductos />}>
            <ListaCategoria slug={categoria.slug} nombre={categoria.nombre} searchParams={searchParams} />
          </Suspense>
        </div>
      </Seccion>
    </>
  );
}

async function ListaCategoria({ slug, nombre, searchParams }: { slug: string; nombre: string } & Pick<Ruta, "searchParams">) {
  const { pagina } = await searchParams;
  return (
    <ResultadosCatalogo
      filtro={{ categoria: slug, pagina: paginaDesde(pagina) }}
      ruta={`/categorias/${slug}`}
      vacio={
        <EstadoVacio
          icono={PackageSearch}
          titulo={`Aún no hay productos en ${nombre}`}
          descripcion="Los proveedores están cargando sus catálogos. Mientras tanto, revisa otras categorías."
          accion={{ href: "/productos", texto: "Ver todo el catálogo" }}
        />
      }
    />
  );
}
