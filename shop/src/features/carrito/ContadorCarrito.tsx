"use client";

import { ShoppingCart } from "lucide-react";
import Link from "next/link";
import { useCarrito } from "@/features/carrito/CarritoProvider";

// Ícono del carrito en el encabezado, con cuántos productos distintos tiene.
export function ContadorCarrito() {
  const { cantidadProductos } = useCarrito();
  const texto = cantidadProductos > 99 ? "99+" : String(cantidadProductos);
  return (
    <Link
      href="/carrito"
      className="relative hover:text-marca"
      aria-label={cantidadProductos > 0 ? `Carrito, ${cantidadProductos} productos` : "Carrito"}
    >
      <ShoppingCart className="size-6" />
      {cantidadProductos > 0 && (
        <span
          aria-hidden="true"
          className="absolute -top-2 -right-2.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-marca px-1 text-[11px] font-bold text-marca-contraste"
        >
          {texto}
        </span>
      )}
    </Link>
  );
}
