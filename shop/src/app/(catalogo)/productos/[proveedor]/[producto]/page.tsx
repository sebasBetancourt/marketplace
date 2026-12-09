import { Suspense } from "react";
import { PageHeader } from "@/components/PageHeader";

// Ficha de producto: /productos/<slug-proveedor>/<slug-producto>.
// Es la página que indexa Google y a la que apuntan las pautas.
// TODO: generateMetadata con nombre, foto y descripción del producto.
export default function ProductoPage({ params }: PageProps<"/productos/[proveedor]/[producto]">) {
  return (
    <Suspense fallback={<PageHeader titulo="Cargando producto…" />}>
      <Producto params={params} />
    </Suspense>
  );
}

async function Producto({ params }: Pick<PageProps<"/productos/[proveedor]/[producto]">, "params">) {
  const { proveedor, producto } = await params;
  return (
    <PageHeader
      titulo={`Producto: ${producto}`}
      descripcion={`Del proveedor ${proveedor}. Ficha, fotos y precio (si el proveedor lo muestra).`}
    />
  );
}
