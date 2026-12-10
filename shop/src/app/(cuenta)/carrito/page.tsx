import type { Metadata } from "next";
import { PageHeader } from "@/components/PageHeader";
import { PaginaCarrito } from "@/features/carrito/PaginaCarrito";

// El carrito es de cada persona: no se indexa.
export const metadata: Metadata = { title: "Carrito", robots: { index: false } };

export default function CarritoPage() {
  return (
    <>
      <PageHeader titulo="Carrito" />
      <PaginaCarrito />
    </>
  );
}
