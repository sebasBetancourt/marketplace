import { Check, ChevronRight, CircleCheck, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Migas } from "@/components/Migas";
import { PageHeader } from "@/components/PageHeader";
import { TituloFila } from "@/components/TituloFila";
import { BonoFicha } from "@/features/bonos/BonoFicha";
import { AgregarFicha } from "@/features/carrito/AgregarFicha";
import { Galeria } from "@/features/catalogo/Galeria";
import { GrillaProductos } from "@/features/catalogo/GrillaProductos";
import { Precio } from "@/features/catalogo/Precio";
import { PreciosSesion } from "@/features/catalogo/PreciosSesion";
import { idsConSesion, listarCatalogo, obtenerProducto, type ProductoCatalogo } from "@/lib/catalogo";
import { urlArchivo, urlProducto } from "@/lib/urls";

// Ficha de producto: /productos/<slug-proveedor>/<slug-producto>.
// Es la página que indexa Google y a la que apuntan las pautas (docs/diseno.md).
type Ruta = PageProps<"/productos/[proveedor]/[producto]">;

// Por qué comprar en S.T.A.R. Solo lo que el sistema cumple hoy.
const razones: { titulo: string; texto: string }[] = [
  { titulo: "Un solo pedido", texto: "agrega productos de varios proveedores y envíalos juntos" },
  { titulo: "Precio de mayorista", texto: "el proveedor te confirma el precio final antes de despachar" },
  { titulo: "Seguimiento", texto: "ve en tu cuenta en qué va tu pedido con cada proveedor" },
];

export async function generateMetadata({ params }: Ruta): Promise<Metadata> {
  const { proveedor, producto } = await params;
  const p = await obtenerProducto(proveedor, producto);
  if (!p) return { title: "Producto no encontrado" };
  return {
    title: `${p.nombre} · ${p.proveedor.nombre}`,
    description:
      p.descripcion?.slice(0, 160) ??
      `${p.nombre}${p.marca ? ` ${p.marca}` : ""} al por mayor para ferreterías. Proveedor: ${p.proveedor.nombre}, ${p.proveedor.ciudad}.`,
    alternates: { canonical: urlProducto(p) },
  };
}

export default function ProductoPage({ params }: Ruta) {
  return (
    <Suspense fallback={<PageHeader titulo="Cargando producto…" />}>
      <Producto params={params} />
    </Suspense>
  );
}

async function Producto({ params }: Pick<Ruta, "params">) {
  const { proveedor, producto } = await params;
  const p = await obtenerProducto(proveedor, producto);
  // Inexistente, inactivo, bloqueado o de una distribuidora suspendida.
  if (!p) notFound();

  const url = urlProducto(p);
  const fotos = (p.imagenes?.length ? p.imagenes : p.imagen_url ? [p.imagen_url] : [])
    .map((f) => urlArchivo(f))
    .filter((f): f is string => !!f);
  const relacionados = await parecidos(p);

  const datos: [string, string][] = [
    ["Referencia (SKU)", p.sku],
    ["Se vende por", p.unidad_venta],
    ...(p.marca ? ([["Marca", p.marca]] as [string, string][]) : []),
    ...(p.categoria ? ([["Categoría", p.categoria.nombre]] as [string, string][]) : []),
    ["Proveedor", `${p.proveedor.nombre} (${p.proveedor.ciudad})`],
    ...(p.precio.estado !== "a_negociar"
      ? ([["IVA", p.precio.iva_pct > 0 ? `${p.precio.iva_pct} %` : "No lleva"]] as [string, string][])
      : []),
  ];

  return (
    <PreciosSesion ids={idsConSesion([p, ...relacionados])}>
      <Migas
        items={[
          { href: "/productos", texto: "Catálogo" },
          ...(p.categoria ? [{ href: `/categorias/${p.categoria.slug}`, texto: p.categoria.nombre }] : []),
          { texto: p.nombre },
        ]}
      />

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_22rem] lg:items-start">
        <Galeria fotos={fotos} nombre={p.nombre} />

        <div className="min-w-0">
          <h1 className="text-2xl leading-snug text-zinc-900">{p.nombre}</h1>
          <p className="mt-4 text-sm text-zinc-700">
            {p.marca && (
              <>
                Marca{" "}
                <Link href={`/buscar?q=${encodeURIComponent(p.marca)}`} className="text-marca-texto hover:underline">
                  {p.marca}
                </Link>{" "}
                <span className="text-zinc-400">|</span>{" "}
              </>
            )}
            SKU {p.sku} <span className="text-zinc-400">|</span> Por {p.unidad_venta}
          </p>
          <p className="mt-5 flex items-center gap-1.5 text-sm font-bold text-green-800 uppercase">
            <CircleCheck className="size-4" aria-hidden="true" /> Disponible para pedir
          </p>

          <p className="mt-6 text-sm font-semibold text-zinc-900">Por qué te conviene pedir en S.T.A.R:</p>
          <ul className="mt-2 flex flex-col gap-2 text-sm text-zinc-700">
            {razones.map((r) => (
              <li key={r.titulo} className="flex items-start gap-2">
                <Check className="mt-0.5 size-4 shrink-0 text-green-700" strokeWidth={3} aria-hidden="true" />
                <span>
                  <strong className="font-semibold text-zinc-900">{r.titulo}</strong> – {r.texto}
                </span>
              </li>
            ))}
          </ul>
          <a href="#detalles" className="mt-5 inline-block text-sm text-marca-texto hover:underline">
            Ver descripción completa y detalles del producto
          </a>
        </div>

        {/* Caja de compra: fija al desplazarse en escritorio. */}
        <aside className="flex flex-col gap-4 lg:sticky lg:top-4" aria-label="Precio y pedido">
          <div className="rounded-md bg-white p-4 shadow-[0_1px_8px_rgba(0,0,0,0.15)]">
            <Precio id={p.id} precio={p.precio} desde={url} tamano="ficha" />
            <AgregarFicha producto={p} />
            <p className="mt-3 text-xs text-zinc-600">
              <strong className="text-zinc-800">El proveedor te confirma el precio final</strong> antes de despachar. Sin
              compromiso hasta que lo apruebes.
            </p>
          </div>
          <BonoFicha escalones={p.bono} proveedor={p.proveedor.nombre} />

          <Link
            href={`/proveedores/${p.proveedor.slug}`}
            className="flex items-center justify-between gap-3 rounded-md bg-marca/20 px-3 py-3 text-sm hover:bg-marca/30"
          >
            <span>
              <span className="text-zinc-700">Vendido por</span>{" "}
              <strong className="text-zinc-900">{p.proveedor.nombre}</strong>
              <span className="block text-xs text-zinc-700">
                <span className="font-semibold underline">Visitar tienda</span> · {p.proveedor.ciudad}
              </span>
            </span>
            <ChevronRight className="size-5 shrink-0 text-tinta" aria-hidden="true" />
          </Link>

          <div className="flex flex-col gap-1 text-xs text-zinc-700">
            <p>
              <strong>Entrega:</strong> la acuerdas con {p.proveedor.nombre} al confirmar el pedido.
            </p>
            <p className="mt-2 flex items-center gap-1.5">
              <ShieldCheck className="size-4" aria-hidden="true" /> Pedido registrado y con seguimiento en tu cuenta
            </p>
          </div>
        </aside>
      </div>

      {relacionados.length > 0 && (
        <section className="mt-12">
          <TituloFila
            titulo="También te puede interesar"
            verTodo={p.categoria ? `/categorias/${p.categoria.slug}` : "/productos"}
          />
          <GrillaProductos productos={relacionados} fila etiqueta="También te puede interesar" />
        </section>
      )}

      <section id="detalles" className="mt-12 scroll-mt-4">
        <TituloFila titulo="Descripción y detalles" />
        <div className="grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <p className="text-sm leading-relaxed whitespace-pre-line text-zinc-700">
            {p.descripcion ?? "El proveedor todavía no agregó una descripción para este producto."}
          </p>
          <dl className="divide-y divide-zinc-200 border-y border-zinc-200 text-sm">
            {datos.map(([etiqueta, valor]) => (
              <div key={etiqueta} className="flex justify-between gap-4 py-2">
                <dt className="text-zinc-600">{etiqueta}</dt>
                <dd className="text-right font-medium text-zinc-900">{valor}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
    </PreciosSesion>
  );
}

// Productos de la misma categoría (o lo más nuevo), sin el actual.
async function parecidos(p: ProductoCatalogo): Promise<ProductoCatalogo[]> {
  try {
    const r = await listarCatalogo(
      p.categoria ? { categoria: p.categoria.slug, porPagina: 13 } : { orden: "recientes", porPagina: 13 },
    );
    return r.items.filter((x) => x.id !== p.id).slice(0, 12);
  } catch {
    return [];
  }
}
