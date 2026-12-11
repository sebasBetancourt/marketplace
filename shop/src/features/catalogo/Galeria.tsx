"use client";

import { Package } from "lucide-react";
import { useState } from "react";

// Fotos de la ficha: miniaturas en columna a la izquierda y la foto grande.
export function Galeria({ fotos, nombre }: { fotos: string[]; nombre: string }) {
  const [activa, setActiva] = useState(0);
  if (fotos.length === 0) {
    return (
      <div className="flex aspect-square items-center justify-center bg-white">
        <Package className="size-24 text-zinc-300" strokeWidth={1} aria-hidden="true" />
      </div>
    );
  }
  return (
    <div className="flex gap-3">
      {fotos.length > 1 && (
        <ul className="flex w-12 shrink-0 flex-col gap-2" aria-label="Fotos del producto">
          {fotos.map((f, i) => (
            <li key={f}>
              <button
                type="button"
                onClick={() => setActiva(i)}
                onMouseEnter={() => setActiva(i)}
                aria-label={`Ver foto ${i + 1}`}
                aria-current={i === activa}
                className={`flex size-12 items-center justify-center overflow-hidden rounded border bg-white p-0.5 ${
                  i === activa ? "border-2 border-tinta" : "border-zinc-300 hover:border-zinc-500"
                }`}
              >
                <img src={f} alt="" className="size-full object-contain" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex aspect-square min-w-0 flex-1 items-center justify-center bg-white">
        <img src={fotos[activa]} alt={nombre} className="max-h-full max-w-full object-contain" />
      </div>
    </div>
  );
}
