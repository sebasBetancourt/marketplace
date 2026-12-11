import { Barcode, Boxes, Package, Percent, Store, Tag, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Migas } from "@/components/Migas";
import { PageHeader } from "@/components/PageHeader";
import { Seccion } from "@/components/Seccion";
import { AgregarFicha } from "@/features/carrito/AgregarFicha";
import { Precio } from "@/features/catalogo/Precio";
import { PreciosSesion } from "@/features/catalogo/PreciosSesion";
import { idsConSesion, obtenerProducto } from "@/lib/catalogo";
import { urlArchivo, urlProducto } from "@/lib/urls";

// Ficha de producto: /productos/<slug-proveedor>/<slug-producto>.
// Es la página que indexa Google y a la que apuntan las pautas (docs/diseno.md).
type Ruta = PageProps<"/productos/[proveedor]/[producto]">;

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
  const caracteristicas: { icono: LucideIcon; etiqueta: string; valor: string }[] = [
    { icono: Barcode, etiqueta: "Referencia (SKU)", valor: p.sku },
    { icono: Boxes, etiqueta: "Se vende por", valor: p.unidad_venta },
    ...(p.marca ? [{ icono: Tag, etiqueta: "Marca", valor: p.marca }] : []),
    ...(p.categoria ? [{ icono: Package, etiqueta: "Categoría", valor: p.categoria.nombre }] : []),
    { icono: Store, etiqueta: "Proveedor", valor: `${p.proveedor.nombre} (${p.proveedor.ciudad})` },
    ...(p.precio.estado !== "a_negociar"
      ? [{ icono: Percent, etiqueta: "IVA", valor: p.precio.iva_pct > 0 ? `${p.precio.iva_pct} %` : "No lleva" }]
      : []),
  ];

  return (
    <PreciosSesion ids={idsConSesion([p])}>
      <Migas
        items={[
          { href: "/productos", texto: "Catálogo" },
          ...(p.categoria ? [{ href: `/categorias/${p.categoria.slug}`, texto: p.categoria.nombre }] : []),
          { texto: p.nombre },
        ]}
      />
      <div className="grid gap-4 lg:grid-cols-[1fr_20rem] lg:items-start">
        <Seccion>
          <div className="grid gap-6 md:grid-cols-2">
            <div className="flex aspect-square items-center justify-center overflow-hidden rounded-lg bg-zinc-50">
              {p.imagenes?.[0] || p.imagen_url ? (
                <img
                  src={urlArchivo(p.imagenes?.[0] ?? p.imagen_url)}
                  alt={p.nombre}
                  className="size-full object-contain"
                />
              ) : (
                <Package className="size-24 text-zinc-300" strokeWidth={1} aria-hidden="true" />
              )}
            </div>
            <div>
              <Link
                href={`/proveedores/${p.proveedor.slug}`}
                className="text-sm font-semibold text-marca-texto hover:underline"
              >
                {p.proveedor.nombre}
              </Link>
              <h1 className="mt-1 text-2xl font-bold text-zinc-900">{p.nombre}</h1>
              <p className="mt-1 text-sm text-zinc-600">
                {p.marca && <>Marca: {p.marca} · </>}SKU: {p.sku}
              </p>
              {p.descripcion && <p className="mt-4 text-sm whitespace-pre-line text-zinc-700">{p.descripcion}</p>}
            </div>
          </div>
        </Seccion>

        {/* Caja de compra: fija al desplazarse en escritorio. */}
        <aside className="rounded-xl bg-white p-5 shadow-xs lg:sticky lg:top-4" aria-label="Precio y pedido">
          <Precio id={p.id} precio={p.precio} desde={url} tamano="ficha" />
          <p className="mt-1 text-xs text-zinc-600">Por {p.unidad_venta}</p>
          <AgregarFicha producto={p} />
        </aside>
      </div>

      <Seccion titulo="Características" className="mt-4">
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {caracteristicas.map(({ icono: Icono, etiqueta, valor }) => (
            <li key={etiqueta} className="flex items-center gap-3 rounded-lg border border-zinc-200 p-3">
              <Icono className="size-6 shrink-0 text-tinta" strokeWidth={1.5} aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-xs text-zinc-600">{etiqueta}</p>
                <p className="truncate text-sm font-semibold text-zinc-900">{valor}</p>
              </div>
            </li>
          ))}
        </ul>
      </Seccion>
    </PreciosSesion>
  );
}
