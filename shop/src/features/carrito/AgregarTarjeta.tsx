"use client";

import { useState } from "react";
import { useCarrito } from "@/features/carrito/CarritoProvider";
import { SelectorCantidad } from "@/features/carrito/SelectorCantidad";
import type { ProductoCatalogo } from "@/lib/catalogo";

// "Agregar" en la tarjeta de producto. Si ya está en el carrito, se ajusta la
// cantidad ahí mismo (bajar a cero lo quita).
export function AgregarTarjeta({ producto }: { producto: ProductoCatalogo }) {
  const carrito = useCarrito();
  const [error, setError] = useState<string | null>(null);
  const cantidad = carrito.cantidadDe(producto.id);

  if (carrito.modo === "no-permitido") return null;

  async function cambiar(n: number) {
    setError(await carrito.guardar(producto, n));
  }

  return (
    <div className="mt-3">
      {cantidad > 0 ? (
        <SelectorCantidad valor={cantidad} minimo={0} onCambiar={cambiar} etiqueta={producto.nombre} />
      ) : (
        <button
          type="button"
          onClick={() => cambiar(1)}
          disabled={!carrito.listo}
          className="w-full rounded-lg bg-marca py-2 font-titulo text-sm font-bold text-marca-contraste hover:bg-marca-hover disabled:opacity-60"
        >
          Agregar<span className="sr-only"> {producto.nombre} al carrito</span>
        </button>
      )}
      {error && (
        <p role="alert" className="mt-1 text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
