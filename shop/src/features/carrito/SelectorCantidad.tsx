"use client";

import { Minus, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { CANTIDAD_MAXIMA } from "@/features/carrito/CarritoProvider";

type Props = {
  valor: number;
  onCambiar: (cantidad: number) => void;
  // 0 permite bajar hasta quitar el producto (el "-" se vuelve una papelera).
  minimo?: 0 | 1;
  etiqueta: string;
  deshabilitado?: boolean;
};

// [- n +] con el número editable a mano (al salir del campo o con Enter).
export function SelectorCantidad({ valor, onCambiar, minimo = 1, etiqueta, deshabilitado }: Props) {
  const [texto, setTexto] = useState<string | null>(null);

  function confirmar() {
    if (texto === null) return;
    const n = Number(texto);
    setTexto(null);
    if (Number.isInteger(n) && n !== valor) onCambiar(Math.min(Math.max(n, minimo), CANTIDAD_MAXIMA));
  }

  const quita = minimo === 0 && valor <= 1;
  return (
    <div className="inline-flex items-center rounded-lg border border-zinc-300 bg-white">
      <button
        type="button"
        onClick={() => onCambiar(valor - 1)}
        disabled={deshabilitado || (!quita && valor <= minimo)}
        aria-label={quita ? `Quitar ${etiqueta}` : `Una unidad menos de ${etiqueta}`}
        className="flex size-9 items-center justify-center rounded-l-lg text-zinc-800 hover:bg-zinc-100 disabled:opacity-40"
      >
        {quita ? <Trash2 className="size-4" aria-hidden="true" /> : <Minus className="size-4" aria-hidden="true" />}
      </button>
      <input
        type="text"
        inputMode="numeric"
        aria-label={`Cantidad de ${etiqueta}`}
        value={texto ?? String(valor)}
        disabled={deshabilitado}
        onChange={(e) => setTexto(e.target.value.replace(/\D/g, "").slice(0, 6))}
        onBlur={confirmar}
        onKeyDown={(e) => e.key === "Enter" && confirmar()}
        className="w-14 border-x border-zinc-300 py-1.5 text-center text-sm font-semibold tabular-nums outline-none focus:bg-zinc-50"
      />
      <button
        type="button"
        onClick={() => onCambiar(valor + 1)}
        disabled={deshabilitado || valor >= CANTIDAD_MAXIMA}
        aria-label={`Una unidad más de ${etiqueta}`}
        className="flex size-9 items-center justify-center rounded-r-lg text-zinc-800 hover:bg-zinc-100 disabled:opacity-40"
      >
        <Plus className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
