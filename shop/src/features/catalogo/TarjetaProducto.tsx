import { Package } from "lucide-react";
import Link from "next/link";
import { AgregarTarjeta } from "@/features/carrito/AgregarTarjeta";
import { Precio } from "@/features/catalogo/Precio";
import type { ProductoCatalogo } from "@/lib/catalogo";
import { urlArchivo, urlProducto } from "@/lib/urls";

// Tarjeta de producto (docs/diseno.md): imagen, nombre en dos líneas,
// proveedor, precio según la visibilidad y "Agregar".
export function TarjetaProducto({ producto: p }: { producto: ProductoCatalogo }) {
  const url = urlProducto(p);
  return (
    // relative: los textos ocultos para lectores de pantalla (sr-only) usan
    // position:absolute; sin esto se salen de la fila con scroll y ensanchan la página.
    <article className="relative flex h-full flex-col rounded-lg border border-zinc-200 bg-white p-3 transition hover:shadow-md">
      <Link href={url} className="group flex flex-1 flex-col">
        <div className="mb-3 flex aspect-square items-center justify-center overflow-hidden rounded-md bg-zinc-50">
          {p.imagen_url ? (
            <img src={urlArchivo(p.imagen_url)} alt="" className="size-full object-contain" />
          ) : (
            <Package className="size-12 text-zinc-300" strokeWidth={1.25} aria-hidden="true" />
          )}
        </div>
        <h3 className="line-clamp-2 text-sm font-semibold text-zinc-900 group-hover:underline">{p.nombre}</h3>
        <p className="mt-1 truncate text-xs text-zinc-600">
          {p.marca ? `${p.marca} · ` : ""}
          {p.proveedor.nombre}
        </p>
      </Link>
      <div className="mt-3">
        <Precio id={p.id} precio={p.precio} desde={url} />
      </div>
      <AgregarTarjeta producto={p} />
    </article>
  );
}
