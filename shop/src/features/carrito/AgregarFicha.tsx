"use client";

import { CircleCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Boton } from "@/components/ui/Boton";
import { CANTIDAD_MAXIMA, useCarrito } from "@/features/carrito/CarritoProvider";
import { SelectorCantidad } from "@/features/carrito/SelectorCantidad";
import type { ProductoCatalogo } from "@/lib/catalogo";

// Cantidad y "Agregar al carrito" en la caja de compra de la ficha. Lo que se
// agrega se SUMA a lo que ya había en el carrito.
export function AgregarFicha({ producto }: { producto: ProductoCatalogo }) {
  const carrito = useCarrito();
  const [cantidad, setCantidad] = useState(1);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [agregado, setAgregado] = useState(false);
  const enCarrito = carrito.cantidadDe(producto.id);

  if (carrito.modo === "no-permitido") {
    return <p className="mt-5 text-sm text-zinc-600">Ingresa con una cuenta de ferretería para comprar.</p>;
  }

  async function agregar() {
    setEnviando(true);
    const err = await carrito.guardar(producto, Math.min(enCarrito + cantidad, CANTIDAD_MAXIMA));
    setEnviando(false);
    setError(err);
    setAgregado(!err);
    if (!err) setCantidad(1);
  }

  return (
    <div className="mt-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <span className="text-sm font-medium text-zinc-800">Cantidad</span>
        <SelectorCantidad
          valor={cantidad}
          onCambiar={(n) => {
            setCantidad(n);
            setAgregado(false);
          }}
          etiqueta={producto.nombre}
        />
      </div>
      <Boton onClick={agregar} cargando={enviando} disabled={!carrito.listo} className="w-full py-3">
        Agregar al carrito
      </Boton>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {agregado ? (
        <p role="status" className="mt-3 flex items-center gap-1.5 text-sm text-zinc-800">
          <CircleCheck className="size-4 text-green-700" aria-hidden="true" />
          Tienes {enCarrito} en tu carrito.
          <Link href="/carrito" className="ml-auto font-semibold text-marca-texto hover:underline">
            Ver carrito
          </Link>
        </p>
      ) : (
        enCarrito > 0 && (
          <p className="mt-3 text-sm text-zinc-600">
            Ya tienes {enCarrito} en tu{" "}
            <Link href="/carrito" className="font-semibold text-marca-texto hover:underline">
              carrito
            </Link>
            .
          </p>
        )
      )}
    </div>
  );
}
