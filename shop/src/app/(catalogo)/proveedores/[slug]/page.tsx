import { MapPin, PackageSearch, Store } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Migas } from "@/components/Migas";
import { PageHeader } from "@/components/PageHeader";
import { Seccion } from "@/components/Seccion";
import { CargandoProductos } from "@/features/catalogo/CargandoProductos";
import { ResultadosCatalogo } from "@/features/catalogo/ResultadosCatalogo";
import { obtenerProveedor, paginaDesde } from "@/lib/catalogo";

type Ruta = PageProps<"/proveedores/[slug]">;

export async function generateMetadata({ params }: Ruta): Promise<Metadata> {
  const { slug } = await params;
  const proveedor = await obtenerProveedor(slug);
  if (!proveedor) return { title: "Proveedor no encontrado" };
  return {
    title: proveedor.nombre,
    description: `Catálogo mayorista de ${proveedor.nombre} (${proveedor.ciudad}) para ferreterías. Pide en línea.`,
  };
}

export default function ProveedorPage({ params, searchParams }: Ruta) {
  return (
    <Suspense fallback={<PageHeader titulo="Cargando proveedor…" />}>
      <Proveedor params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Proveedor({ params, searchParams }: Ruta) {
  const { slug } = await params;
  const proveedor = await obtenerProveedor(slug);
  // Inexistente o suspendida: "no encontrada".
  if (!proveedor) notFound();

  return (
    <>
      <Migas items={[{ href: "/productos", texto: "Catálogo" }, { texto: proveedor.nombre }]} />
      <header className="mb-4 flex items-center gap-4">
        <div className="flex size-14 shrink-0 items-center justify-center rounded-full bg-tinta" aria-hidden="true">
          <Store className="size-7 text-marca" strokeWidth={1.75} />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-zinc-900">{proveedor.nombre}</h1>
          <p className="flex items-center gap-1 text-sm text-zinc-600">
            <MapPin className="size-3.5" aria-hidden="true" /> {proveedor.ciudad}
          </p>
        </div>
      </header>
      <Seccion titulo="Productos">
        <Suspense fallback={<CargandoProductos />}>
          <Lista proveedor={proveedor} searchParams={searchParams} />
        </Suspense>
      </Seccion>
    </>
  );
}

async function Lista({
  proveedor,
  searchParams,
}: { proveedor: { slug: string; nombre: string } } & Pick<Ruta, "searchParams">) {
  const { pagina } = await searchParams;
  return (
    <ResultadosCatalogo
      filtro={{ proveedor: proveedor.slug, orden: "nombre", pagina: paginaDesde(pagina) }}
      ruta={`/proveedores/${proveedor.slug}`}
      vacio={
        <EstadoVacio
          icono={PackageSearch}
          titulo={`${proveedor.nombre} todavía no publica productos`}
          descripcion="Está cargando su catálogo. Mientras tanto, mira lo que tienen los demás proveedores."
          accion={{ href: "/productos", texto: "Ver todo el catálogo" }}
        />
      }
    />
  );
}
