import { PackageSearch } from "lucide-react";
import { Suspense } from "react";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Migas } from "@/components/Migas";
import { PageHeader } from "@/components/PageHeader";
import { Pildora } from "@/components/Pildora";
import { Seccion } from "@/components/Seccion";
import { categoriasProvisionales, nombreDesdeSlug } from "@/lib/categorias";

export default function CategoriaPage({ params }: PageProps<"/categorias/[slug]">) {
  return (
    <Suspense fallback={<PageHeader titulo="Cargando categoría…" />}>
      <Categoria params={params} />
    </Suspense>
  );
}

async function Categoria({ params }: Pick<PageProps<"/categorias/[slug]">, "params">) {
  const { slug } = await params;
  const nombre = nombreDesdeSlug(slug);
  return (
    <>
      <Migas items={[{ href: "/productos", texto: "Catálogo" }, { texto: nombre }]} />
      <PageHeader titulo={nombre} />
      <Seccion>
        <div className="mb-2 flex gap-2 overflow-x-auto pb-1">
          <Pildora href="/productos" texto="Todo" />
          {categoriasProvisionales.map((c) => (
            <Pildora key={c.slug} href={`/categorias/${c.slug}`} texto={c.nombre} activa={c.slug === slug} />
          ))}
        </div>
        <EstadoVacio
          icono={PackageSearch}
          titulo={`Aún no hay productos en ${nombre}`}
          descripcion="Los proveedores están cargando sus catálogos. Mientras tanto, revisa otras categorías."
          accion={{ href: "/productos", texto: "Ver todo el catálogo" }}
        />
      </Seccion>
    </>
  );
}
