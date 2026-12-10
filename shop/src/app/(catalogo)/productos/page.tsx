import { PackageSearch } from "lucide-react";
import type { Metadata } from "next";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Migas } from "@/components/Migas";
import { PageHeader } from "@/components/PageHeader";
import { Pildora } from "@/components/Pildora";
import { Seccion } from "@/components/Seccion";
import { categoriasProvisionales } from "@/lib/categorias";

export const metadata: Metadata = { title: "Catálogo" };

export default function ProductosPage() {
  return (
    <>
      <Migas items={[{ texto: "Catálogo" }]} />
      <PageHeader titulo="Catálogo" descripcion="Productos de todos los proveedores, por categoría." />
      <Seccion>
        <div className="mb-2 flex gap-2 overflow-x-auto pb-1">
          <Pildora href="/productos" texto="Todo" activa />
          {categoriasProvisionales.map((c) => (
            <Pildora key={c.slug} href={`/categorias/${c.slug}`} texto={c.nombre} />
          ))}
        </div>
        <EstadoVacio
          icono={PackageSearch}
          titulo="Todavía no hay productos publicados"
          descripcion="Los proveedores están cargando sus catálogos. Vuelve pronto o crea tu cuenta para pedir apenas estén listos."
          accion={{ href: "/registro", texto: "Crear mi cuenta" }}
        />
      </Seccion>
    </>
  );
}
