import { ChevronRight, PackageSearch, Scale, Search, Send, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Carrusel } from "@/components/Carrusel";
import { EstadoVacio } from "@/components/EstadoVacio";
import { beneficios } from "@/components/FranjaBeneficios";
import { SegunSesion } from "@/components/SegunSesion";
import { TituloFila } from "@/components/TituloFila";
import { GrillaProductos } from "@/features/catalogo/GrillaProductos";
import { listarCatalogo, productosConBono, type ProductoCatalogo } from "@/lib/catalogo";
import { obtenerCategorias, principales } from "@/lib/categorias";

// Cómo funciona, en tres pasos (tarjetas bajo el banner).
const pasos: { icono: LucideIcon; titulo: string; texto: string }[] = [
  { icono: Search, titulo: "Busca.", texto: "Encuentra en un solo lugar los productos de todos los proveedores de la región." },
  { icono: Scale, titulo: "Compara.", texto: "Revisa marcas, referencias y precios de mayorista sin llamar a cada proveedor." },
  { icono: Send, titulo: "Pide.", texto: "Envía un solo pedido: cada proveedor recibe su parte y te confirma el precio." },
];

// Filas por categoría en la portada.
const maxFilasCategoria = 4;

export default async function InicioPage() {
  const [recientes, conBono, filasCategoria, marcas] = await Promise.all([
    productos({ orden: "recientes", porPagina: 14 }),
    productosConBonoSeguro(),
    filasPorCategoria(),
    marcasPopulares(),
  ]);

  return (
    <div className="flex flex-col gap-10">
      {/* Banner principal */}
      <section className="relative -mx-4 overflow-hidden bg-tinta px-6 py-12 text-white sm:mx-0 sm:rounded-sm sm:px-12 sm:py-16">
        <div aria-hidden="true" className="absolute -top-16 right-[28%] hidden h-[28rem] w-10 rotate-[35deg] bg-marca lg:block" />
        <div aria-hidden="true" className="absolute -top-16 right-[34%] hidden h-[28rem] w-3 rotate-[35deg] bg-marca/70 lg:block" />
        <div className="relative flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="font-titulo text-4xl leading-[1.05] font-bold uppercase sm:text-6xl">
              Todo para tu ferretería
              <span className="block text-marca">en un solo pedido</span>
            </h1>
            <p className="mt-4 max-w-xl text-zinc-300">
              Los catálogos de todos los proveedores de Pasto y Nariño, con precios de mayorista.
            </p>
          </div>
          <Link
            href="/productos"
            className="self-start rounded-md bg-white px-8 py-4 text-xl font-bold text-tinta shadow-lg hover:bg-zinc-100 lg:self-center"
          >
            Ver catálogo
          </Link>
        </div>
      </section>

      {/* Cómo funciona */}
      <section>
        <h2 className="mb-5 text-center text-xl text-zinc-800 sm:text-2xl">
          ¡Todo el surtido de tu ferretería, <span className="font-semibold italic">en un solo lugar</span>!
        </h2>
        <ul className="grid gap-4 md:grid-cols-3">
          {pasos.map(({ icono: Icono, titulo, texto }) => (
            <li
              key={titulo}
              className="flex items-center gap-4 rounded-md bg-gradient-to-br from-tinta to-zinc-700 p-4 text-white"
            >
              <span className="flex size-16 shrink-0 items-center justify-center rounded-full bg-white">
                <Icono className="size-8 text-tinta" strokeWidth={2} aria-hidden="true" />
              </span>
              <span>
                <span className="block text-lg font-bold">{titulo}</span>
                <span className="block text-sm text-zinc-200">{texto}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      {/* Franja de registro */}
      <SegunSesion
        sinSesion={
          <Link
            href="/registro?tipo=comprar"
            className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-md bg-gradient-to-r from-marca via-marca/80 to-amber-100 px-4 py-4 text-center text-sm text-marca-contraste hover:brightness-95"
          >
            <span className="text-base font-bold">¿Tienes una ferretería?</span>
            <span className="rounded bg-tinta px-1.5 py-0.5 text-xs font-bold text-marca">GRATIS</span>
            <span>Crea tu cuenta y ve los precios de todos los proveedores.</span>
            <span className="font-bold underline">Crear mi cuenta</span>
          </Link>
        }
        conSesion={
          <Link
            href="/mis-pedidos"
            className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-md bg-gradient-to-r from-marca via-marca/80 to-amber-100 px-4 py-4 text-center text-sm text-marca-contraste hover:brightness-95"
          >
            <span className="text-base font-bold">Tus pedidos, al día.</span>
            <span>Revisa en qué va cada pedido con cada proveedor.</span>
            <span className="font-bold underline">Ver mis pedidos</span>
          </Link>
        }
      />

      {recientes.length === 0 ? (
        <EstadoVacio
          icono={PackageSearch}
          titulo="Muy pronto verás aquí los productos"
          descripcion="Los proveedores están cargando sus catálogos. Crea tu cuenta para pedir apenas estén publicados."
          accion={{ href: "/registro", texto: "Crear mi cuenta" }}
        />
      ) : (
        <section>
          <TituloFila titulo="Lo más nuevo del catálogo esta semana" verTodo="/productos" />
          <GrillaProductos productos={recientes} fila etiqueta="Lo más nuevo del catálogo" />
        </section>
      )}

      {conBono.length > 0 && (
        <section>
          <TituloFila titulo="Productos con bono para tu próxima compra" />
          <GrillaProductos productos={conBono} fila etiqueta="Productos con bono" />
        </section>
      )}

      {filasCategoria.slice(0, 1).map((f) => (
        <FilaCategoria key={f.slug} {...f} />
      ))}

      {/* Banda de ventajas */}
      <section className="grid items-center gap-5 rounded-md bg-tinta px-6 py-5 text-white md:grid-cols-[auto_1fr]">
        <h2 className="text-center font-titulo text-2xl font-bold tracking-wide uppercase md:max-w-44 md:text-left">
          Comprar en S.T.A.R <span className="text-marca">tiene ventajas</span>
        </h2>
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {beneficios.map(({ icono: Icono, titulo, texto }) => (
            <li key={titulo} className="flex items-center gap-3">
              <Icono className="size-9 shrink-0 text-marca" strokeWidth={1.5} aria-hidden="true" />
              <span className="leading-tight">
                <span className="block text-sm font-bold uppercase">{titulo}</span>
                <span className="block text-sm text-zinc-300">{texto}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      {marcas.length > 0 && (
        <section>
          <div className="mb-3">
            <Link href="/productos" className="text-lg font-semibold text-marca-texto hover:underline">
              Ver todo el catálogo
            </Link>
            <h2 className="text-lg text-zinc-800">Marcas populares</h2>
          </div>
          <Carrusel etiqueta="Marcas populares">
            {marcas.map((m) => (
              <li key={m} className="w-40 shrink-0 snap-start sm:w-44">
                <Link
                  href={`/buscar?q=${encodeURIComponent(m)}`}
                  className="flex h-28 items-center justify-center rounded-md bg-white p-3 text-center font-titulo text-xl font-bold tracking-wide text-tinta uppercase shadow-[0_1px_6px_rgba(0,0,0,0.12)] hover:shadow-[0_4px_14px_rgba(0,0,0,0.18)]"
                >
                  {m}
                </Link>
              </li>
            ))}
          </Carrusel>
        </section>
      )}

      {filasCategoria.slice(1).map((f) => (
        <FilaCategoria key={f.slug} {...f} />
      ))}

      <Link
        href="/productos"
        className="mx-auto flex items-center gap-1 rounded-md bg-marca px-6 py-3 font-bold text-marca-contraste hover:bg-marca-hover"
      >
        Ver todo el catálogo <ChevronRight className="size-5" aria-hidden="true" />
      </Link>
    </div>
  );
}

type Fila = { slug: string; nombre: string; items: ProductoCatalogo[] };

function FilaCategoria({ slug, nombre, items }: Fila) {
  return (
    <section>
      <TituloFila titulo={`Lo más nuevo en ${nombre.toLowerCase()}`} verTodo={`/categorias/${slug}`} />
      <GrillaProductos productos={items} fila etiqueta={nombre} />
    </section>
  );
}

// En la portada, si la API no responde, cada bloque se oculta en lugar de mostrar un error.
async function productos(f: Parameters<typeof listarCatalogo>[0]): Promise<ProductoCatalogo[]> {
  try {
    return (await listarCatalogo(f)).items;
  } catch (e) {
    console.error("No se pudieron cargar productos de la portada", e);
    return [];
  }
}

async function productosConBonoSeguro(): Promise<ProductoCatalogo[]> {
  try {
    return await productosConBono(14);
  } catch (e) {
    console.error("No se pudieron cargar los productos con bono", e);
    return [];
  }
}

// Una fila por categoría principal con productos (las primeras que tengan).
async function filasPorCategoria(): Promise<Fila[]> {
  const cats = principales(await obtenerCategorias()).slice(0, maxFilasCategoria * 2);
  const filas = await Promise.all(
    cats.map(async (c) => ({
      slug: c.slug,
      nombre: c.nombre,
      items: await productos({ categoria: c.slug, orden: "recientes", porPagina: 12 }),
    })),
  );
  return filas.filter((f) => f.items.length >= 3).slice(0, maxFilasCategoria);
}

// Las marcas que más productos tienen entre los publicados.
async function marcasPopulares(): Promise<string[]> {
  const items = await productos({ orden: "recientes", porPagina: 60 });
  const conteo = new Map<string, number>();
  for (const p of items) {
    const m = p.marca?.trim();
    if (m) conteo.set(m, (conteo.get(m) ?? 0) + 1);
  }
  return [...conteo.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([m]) => m);
}
