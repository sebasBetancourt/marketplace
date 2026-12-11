"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

// Fila con desplazamiento horizontal y flechas a los lados. En celular se
// desliza con el dedo; las flechas solo aparecen cuando hay hacia dónde ir.
export function Carrusel({ children, etiqueta }: { children: ReactNode; etiqueta: string }) {
  const fila = useRef<HTMLUListElement>(null);
  const [puede, setPuede] = useState({ atras: false, adelante: false });

  const medir = useCallback(() => {
    const el = fila.current;
    if (!el) return;
    setPuede({ atras: el.scrollLeft > 4, adelante: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  }, []);

  useEffect(() => {
    medir();
    const el = fila.current;
    if (!el) return;
    const obs = new ResizeObserver(medir);
    obs.observe(el);
    return () => obs.disconnect();
  }, [medir]);

  function mover(dir: 1 | -1) {
    const el = fila.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.9, behavior: "smooth" });
  }

  return (
    <div className="relative">
      <ul
        ref={fila}
        onScroll={medir}
        aria-label={etiqueta}
        className="flex snap-x gap-4 overflow-x-auto scroll-smooth px-1 pt-1 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {children}
      </ul>
      {puede.atras && (
        <button
          type="button"
          onClick={() => mover(-1)}
          aria-label="Ver anteriores"
          className="absolute top-1/2 -left-3 hidden size-10 -translate-y-1/2 items-center justify-center rounded-full bg-white text-tinta shadow-md ring-1 ring-zinc-200 hover:bg-zinc-50 sm:flex"
        >
          <ChevronLeft className="size-6" aria-hidden="true" />
        </button>
      )}
      {puede.adelante && (
        <button
          type="button"
          onClick={() => mover(1)}
          aria-label="Ver más"
          className="absolute top-1/2 -right-3 hidden size-10 -translate-y-1/2 items-center justify-center rounded-full bg-white text-tinta shadow-md ring-1 ring-zinc-200 hover:bg-zinc-50 sm:flex"
        >
          <ChevronRight className="size-6" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
