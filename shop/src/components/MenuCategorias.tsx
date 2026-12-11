"use client";

import { ChevronRight, Menu, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

type Cat = { id: number; nombre: string; slug: string; hijas: { id: number; nombre: string; slug: string }[] };

// Botón "Comprar" del encabezado: abre las categorías con sus subcategorías.
export function MenuCategorias({ categorias }: { categorias: Cat[] }) {
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => !caja.current?.contains(e.target as Node) && setAbierto(false);
    const escape = (e: KeyboardEvent) => e.key === "Escape" && setAbierto(false);
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", fuera);
      document.removeEventListener("keydown", escape);
    };
  }, [abierto]);

  return (
    <div ref={caja} className="relative">
      <button
        type="button"
        onClick={() => setAbierto((a) => !a)}
        aria-expanded={abierto}
        aria-haspopup="true"
        className="flex items-center gap-1.5 rounded-md px-2 py-1.5 font-semibold text-tinta hover:bg-zinc-100"
      >
        {abierto ? <X className="size-6" aria-hidden="true" /> : <Menu className="size-6" aria-hidden="true" />}
        <span className="hidden sm:inline">Comprar</span>
        <span className="sr-only sm:hidden">Categorías</span>
      </button>

      {abierto && (
        <div className="absolute top-full left-0 z-30 mt-2 max-h-[70vh] w-[min(42rem,calc(100vw-2rem))] overflow-y-auto rounded-xl bg-white p-4 text-sm shadow-xl ring-1 ring-black/5">
          <Link
            href="/productos"
            onClick={() => setAbierto(false)}
            className="mb-3 flex items-center justify-between rounded-lg bg-marca px-3 py-2 font-bold text-marca-contraste hover:bg-marca-hover"
          >
            Ver todo el catálogo <ChevronRight className="size-4" aria-hidden="true" />
          </Link>
          {categorias.length === 0 ? (
            <p className="px-1 py-2 text-zinc-600">Pronto verás aquí las categorías.</p>
          ) : (
            <ul className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
              {categorias.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`/categorias/${c.slug}`}
                    onClick={() => setAbierto(false)}
                    className="font-semibold text-tinta hover:underline"
                  >
                    {c.nombre}
                  </Link>
                  {c.hijas.length > 0 && (
                    <ul className="mt-1 flex flex-col gap-0.5">
                      {c.hijas.map((h) => (
                        <li key={h.id}>
                          <Link
                            href={`/categorias/${h.slug}`}
                            onClick={() => setAbierto(false)}
                            className="text-zinc-600 hover:text-tinta hover:underline"
                          >
                            {h.nombre}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
