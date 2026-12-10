import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { GrillaProductos } from "@/features/catalogo/GrillaProductos";
import { listarCatalogo, type FiltroCatalogo } from "@/lib/catalogo";

type Props = {
  filtro: FiltroCatalogo;
  // Ruta de la página y parámetros que se conservan al paginar (por ejemplo q).
  ruta: string;
  conservar?: Record<string, string>;
  // Lo que se muestra si no hay ningún producto.
  vacio: ReactNode;
};

// Lista paginada de productos del catálogo con su conteo.
export async function ResultadosCatalogo({ filtro, ruta, conservar = {}, vacio }: Props) {
  const pagina = await listarCatalogo(filtro);
  if (pagina.total === 0) return <>{vacio}</>;

  const paginas = Math.max(1, Math.ceil(pagina.total / pagina.por_pagina));
  // Pidieron una página que ya no existe (por ejemplo, de un enlace viejo).
  if (pagina.items.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-zinc-600">
        Esta página ya no tiene productos.{" "}
        <Link href={enlace(ruta, conservar, 1)} className="font-semibold text-marca-texto hover:underline">
          Volver a la primera
        </Link>
      </p>
    );
  }

  const desde = (pagina.pagina - 1) * pagina.por_pagina + 1;
  const hasta = desde + pagina.items.length - 1;

  return (
    <>
      <p className="mb-3 text-sm text-zinc-600">
        {pagina.total === 1 ? "1 producto" : `${desde}–${hasta} de ${pagina.total} productos`}
      </p>
      <GrillaProductos productos={pagina.items} />
      {paginas > 1 && (
        <nav aria-label="Páginas" className="mt-6 flex items-center justify-center gap-4 text-sm">
          {pagina.pagina > 1 ? (
            <Link
              href={enlace(ruta, conservar, pagina.pagina - 1)}
              className="flex items-center gap-1 rounded-lg border border-zinc-300 px-3 py-2 font-semibold hover:border-zinc-500"
            >
              <ChevronLeft className="size-4" aria-hidden="true" /> Anterior
            </Link>
          ) : (
            <span className="w-[6.5rem]" />
          )}
          <span className="text-zinc-600">
            Página {pagina.pagina} de {paginas}
          </span>
          {pagina.pagina < paginas ? (
            <Link
              href={enlace(ruta, conservar, pagina.pagina + 1)}
              className="flex items-center gap-1 rounded-lg border border-zinc-300 px-3 py-2 font-semibold hover:border-zinc-500"
            >
              Siguiente <ChevronRight className="size-4" aria-hidden="true" />
            </Link>
          ) : (
            <span className="w-[6.5rem]" />
          )}
        </nav>
      )}
    </>
  );
}

function enlace(ruta: string, conservar: Record<string, string>, pagina: number) {
  const params = new URLSearchParams(conservar);
  if (pagina > 1) params.set("pagina", String(pagina));
  const qs = params.toString();
  return qs ? `${ruta}?${qs}` : ruta;
}
