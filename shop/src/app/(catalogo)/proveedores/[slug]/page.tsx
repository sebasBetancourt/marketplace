import { Store } from "lucide-react";
import { Suspense } from "react";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Migas } from "@/components/Migas";
import { PageHeader } from "@/components/PageHeader";
import { Seccion } from "@/components/Seccion";

export default function ProveedorPage({ params }: PageProps<"/proveedores/[slug]">) {
  return (
    <Suspense fallback={<PageHeader titulo="Cargando proveedor…" />}>
      <Proveedor params={params} />
    </Suspense>
  );
}

async function Proveedor({ params }: Pick<PageProps<"/proveedores/[slug]">, "params">) {
  const { slug } = await params;
  return (
    <>
      <Migas items={[{ href: "/productos", texto: "Catálogo" }, { texto: "Proveedor" }]} />
      <Seccion>
        <EstadoVacio
          icono={Store}
          titulo="No encontramos este proveedor"
          descripcion={`Puede que “${decodeURIComponent(slug)}” todavía no haya publicado su catálogo. Busca sus productos en el catálogo general.`}
          accion={{ href: "/productos", texto: "Ver el catálogo" }}
        />
      </Seccion>
    </>
  );
}
