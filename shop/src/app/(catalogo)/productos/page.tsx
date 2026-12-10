import { PackageSearch } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Migas } from "@/components/Migas";
import { PageHeader } from "@/components/PageHeader";
import { PildorasCategorias } from "@/components/PildorasCategorias";
import { Seccion } from "@/components/Seccion";
import { SegunSesion } from "@/components/SegunSesion";
import { CargandoProductos } from "@/features/catalogo/CargandoProductos";
import { ResultadosCatalogo } from "@/features/catalogo/ResultadosCatalogo";
import { paginaDesde } from "@/lib/catalogo";

export const metadata: Metadata = {
  title: "Catálogo",
  description: "Catálogo mayorista para ferreterías: productos de todos los proveedores en un solo lugar.",
};

export default function ProductosPage({ searchParams }: PageProps<"/productos">) {
  return (
    <>
      <Migas items={[{ texto: "Catálogo" }]} />
      <PageHeader titulo="Catálogo" descripcion="Productos de todos los proveedores, por categoría." />
      <Seccion>
        <div className="mb-4">
          <PildorasCategorias conTodo />
        </div>
        <Suspense fallback={<CargandoProductos />}>
          <Lista searchParams={searchParams} />
        </Suspense>
      </Seccion>
    </>
  );
}

async function Lista({ searchParams }: Pick<PageProps<"/productos">, "searchParams">) {
  const { pagina } = await searchParams;
  return (
    <ResultadosCatalogo
      filtro={{ pagina: paginaDesde(pagina) }}
      ruta="/productos"
      vacio={
        <SegunSesion
          sinSesion={
            <EstadoVacio
              icono={PackageSearch}
              titulo="Todavía no hay productos publicados"
              descripcion="Los proveedores están cargando sus catálogos. Vuelve pronto o crea tu cuenta para pedir apenas estén listos."
              accion={{ href: "/registro", texto: "Crear mi cuenta" }}
            />
          }
          conSesion={
            <EstadoVacio
              icono={PackageSearch}
              titulo="Todavía no hay productos publicados"
              descripcion="Los proveedores están cargando sus catálogos. Vuelve pronto: podrás pedir apenas estén listos."
            />
          }
        />
      }
    />
  );
}
