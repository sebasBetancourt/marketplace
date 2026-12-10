import { PackageSearch } from "lucide-react";
import type { Metadata } from "next";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Migas } from "@/components/Migas";
import { PageHeader } from "@/components/PageHeader";
import { PildorasCategorias } from "@/components/PildorasCategorias";
import { Seccion } from "@/components/Seccion";
import { SegunSesion } from "@/components/SegunSesion";

export const metadata: Metadata = { title: "Catálogo" };

export default function ProductosPage() {
  return (
    <>
      <Migas items={[{ texto: "Catálogo" }]} />
      <PageHeader titulo="Catálogo" descripcion="Productos de todos los proveedores, por categoría." />
      <Seccion>
        <div className="mb-2">
          <PildorasCategorias conTodo />
        </div>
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
      </Seccion>
    </>
  );
}
