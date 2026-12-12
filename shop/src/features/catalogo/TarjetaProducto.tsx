import { Package } from "lucide-react";
import Link from "next/link";
import { InsigniaBono } from "@/features/bonos/InsigniaBono";
import { AgregarTarjeta } from "@/features/carrito/AgregarTarjeta";
import { Precio } from "@/features/catalogo/Precio";
import type { ProductoCatalogo } from "@/lib/catalogo";
import { urlArchivo, urlProducto } from "@/lib/urls";

// Tarjeta de producto (docs/diseno.md): foto grande sobre blanco, nombre en
// dos líneas, precio destacado, proveedor en gris y "Agregar".
export function TarjetaProducto({ producto: p }: { producto: ProductoCatalogo }) {
  const url = urlProducto(p);
  return (
    // relative: los textos ocultos para lectores de pantalla (sr-only) usan
    // position:absolute; sin esto se salen de la fila con scroll y ensanchan la página.
    <article className="relative flex h-full flex-col rounded-md bg-white p-3 shadow-[0_1px_6px_rgba(0,0,0,0.12)] transition hover:shadow-[0_4px_14px_rgba(0,0,0,0.18)]">
      <Link href={url} className="group flex flex-1 flex-col">
        <div className="relative mb-3 flex aspect-square items-center justify-center overflow-hidden bg-white">
          <InsigniaBono escalones={p.bono} className="absolute top-0 left-0 z-10" />
          {p.imagen_url ? (
            <img
              src={urlArchivo(p.imagen_url)}
              alt=""
              loading="lazy"
              className="size-full object-contain transition group-hover:scale-[1.03]"
            />
          ) : (
            <Package className="size-14 text-zinc-300" strokeWidth={1.25} aria-hidden="true" />
          )}
        </div>
        <h3 className="line-clamp-2 min-h-[2.5rem] text-sm leading-5 text-zinc-800 group-hover:underline">{p.nombre}</h3>
      </Link>
      <div className="mt-2">
        <Precio id={p.id} precio={p.precio} desde={url} />
      </div>
      <p className="mt-1 truncate text-[11px] tracking-wide text-zinc-500 uppercase">
        {p.marca ? `${p.marca} · ` : ""}
        {p.proveedor.nombre}
      </p>
      <AgregarTarjeta producto={p} />
    </article>
  );
}
