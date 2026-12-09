import { Suspense } from "react";
import { PageHeader } from "@/components/PageHeader";

export default function CategoriaPage({ params }: PageProps<"/categorias/[slug]">) {
  return (
    <Suspense fallback={<PageHeader titulo="Cargando categoría…" />}>
      <Categoria params={params} />
    </Suspense>
  );
}

async function Categoria({ params }: Pick<PageProps<"/categorias/[slug]">, "params">) {
  const { slug } = await params;
  return <PageHeader titulo={`Categoría: ${slug}`} descripcion="Productos de todos los proveedores en esta categoría." />;
}
