import { PackageX } from "lucide-react";
import { Suspense } from "react";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Migas } from "@/components/Migas";
import { PageHeader } from "@/components/PageHeader";
import { Seccion } from "@/components/Seccion";

// Ficha de producto: /productos/<slug-proveedor>/<slug-producto>.
// Es la página que indexa Google y a la que apuntan las pautas. El diseño de la
// ficha con datos (galería, información y caja de compra) está en docs/diseno.md.
export default function ProductoPage({ params }: PageProps<"/productos/[proveedor]/[producto]">) {
  return (
    <Suspense fallback={<PageHeader titulo="Cargando producto…" />}>
      <Producto params={params} />
    </Suspense>
  );
}

async function Producto({ params }: Pick<PageProps<"/productos/[proveedor]/[producto]">, "params">) {
  await params;
  return (
    <>
      <Migas items={[{ href: "/productos", texto: "Catálogo" }, { texto: "Producto" }]} />
      <Seccion>
        <EstadoVacio
          icono={PackageX}
          titulo="Este producto no está disponible"
          descripcion="Puede que el proveedor lo haya retirado o que el enlace esté incompleto. Búscalo en el catálogo."
          accion={{ href: "/productos", texto: "Ir al catálogo" }}
        />
      </Seccion>
    </>
  );
}
