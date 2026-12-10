import { BadgeCheck, Headset, PackageSearch, ShieldCheck, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { EstadoVacio } from "@/components/EstadoVacio";
import { PildorasCategorias } from "@/components/PildorasCategorias";
import { Seccion } from "@/components/Seccion";
import { SegunSesion } from "@/components/SegunSesion";
import { GrillaProductos } from "@/features/catalogo/GrillaProductos";
import { listarCatalogo, type ProductoCatalogo } from "@/lib/catalogo";
import { obtenerCategorias } from "@/lib/categorias";

// Beneficios tomados del catálogo de S.T.A.R.
const beneficios: { icono: LucideIcon; titulo: string; texto: string }[] = [
  { icono: ShieldCheck, titulo: "Calidad", texto: "Productos seleccionados con los más altos estándares." },
  { icono: BadgeCheck, titulo: "Confianza", texto: "Marcas reconocidas y garantía en cada compra." },
  { icono: Headset, titulo: "Asesoría", texto: "Te ayudamos a encontrar lo que necesitas." },
];

export default async function InicioPage() {
  const hayCategorias = (await obtenerCategorias()).length > 0;
  const recientes = await productosRecientes();

  return (
    <div className="flex flex-col gap-6">
      <section className="relative overflow-hidden rounded-xl bg-tinta px-6 py-12 text-white sm:px-10">
        {/* Franjas diagonales amarillas, como en las portadas del catálogo. */}
        <div aria-hidden="true" className="absolute -top-10 right-10 hidden h-72 w-6 rotate-[35deg] bg-marca sm:block" />
        <div aria-hidden="true" className="absolute -top-10 right-24 hidden h-72 w-2 rotate-[35deg] bg-marca/70 sm:block" />

        <h1 className="font-titulo text-4xl leading-tight font-bold uppercase sm:text-6xl">
          Todo para tu ferretería
          <span className="block text-marca">en un solo lugar</span>
        </h1>
        <p className="mt-4 max-w-xl text-zinc-300">
          Busca entre los catálogos de todos los proveedores, compara y haz un solo pedido.
        </p>
        <div className="mt-7 flex flex-wrap gap-3">
          <Link
            href="/productos"
            className="rounded-lg bg-marca px-5 py-2.5 text-sm font-bold text-marca-contraste hover:bg-marca-hover"
          >
            Ver catálogo
          </Link>
          <SegunSesion
            sinSesion={
              <Link
                href="/registro?tipo=comprar"
                className="rounded-lg border border-white/50 px-5 py-2.5 text-sm font-semibold hover:border-white hover:bg-white/10"
              >
                Registrar mi ferretería
              </Link>
            }
            conSesion={
              <Link
                href="/mis-pedidos"
                className="rounded-lg border border-white/50 px-5 py-2.5 text-sm font-semibold hover:border-white hover:bg-white/10"
              >
                Mis pedidos
              </Link>
            }
          />
        </div>
      </section>

      {hayCategorias && (
        <Seccion titulo="Compra por categoría" verMas={{ href: "/productos", texto: "Ver todo" }}>
          <PildorasCategorias />
        </Seccion>
      )}

      {recientes.length > 0 ? (
        <Seccion titulo="Lo más nuevo del catálogo" verMas={{ href: "/productos", texto: "Ver todo" }}>
          <GrillaProductos productos={recientes} fila />
        </Seccion>
      ) : (
        <Seccion titulo="Productos destacados">
          <SegunSesion
            sinSesion={
              <EstadoVacio
                icono={PackageSearch}
                titulo="Muy pronto verás aquí los productos"
                descripcion="Los proveedores están cargando sus catálogos. Crea tu cuenta para pedir apenas estén publicados."
                accion={{ href: "/registro", texto: "Crear mi cuenta" }}
              />
            }
            conSesion={
              <EstadoVacio
                icono={PackageSearch}
                titulo="Muy pronto verás aquí los productos"
                descripcion="Los proveedores están cargando sus catálogos. Ya tienes tu cuenta lista: podrás pedir apenas estén publicados."
              />
            }
          />
        </Seccion>
      )}

      <section className="grid gap-4 rounded-xl bg-marca p-6 text-marca-contraste sm:grid-cols-3">
        {beneficios.map(({ icono: Icono, titulo, texto }) => (
          <div key={titulo} className="flex items-start gap-3">
            <Icono className="size-8 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <div>
              <h2 className="font-titulo text-lg font-bold tracking-wide uppercase">{titulo}</h2>
              <p className="text-sm">{texto}</p>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}

// En la portada, si la API no responde, se muestra el estado vacío en lugar de un error.
async function productosRecientes(): Promise<ProductoCatalogo[]> {
  try {
    return (await listarCatalogo({ orden: "recientes", porPagina: 12 })).items;
  } catch (e) {
    console.error("No se pudieron cargar los productos de la portada", e);
    return [];
  }
}
