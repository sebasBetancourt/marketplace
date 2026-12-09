import { Suspense } from "react";
import { PageHeader } from "@/components/PageHeader";

export default function ProveedorPage({ params }: PageProps<"/proveedores/[slug]">) {
  return (
    <Suspense fallback={<PageHeader titulo="Cargando proveedor…" />}>
      <Proveedor params={params} />
    </Suspense>
  );
}

async function Proveedor({ params }: Pick<PageProps<"/proveedores/[slug]">, "params">) {
  const { slug } = await params;
  return <PageHeader titulo={`Proveedor: ${slug}`} descripcion="Perfil de la distribuidora y su catálogo." />;
}
