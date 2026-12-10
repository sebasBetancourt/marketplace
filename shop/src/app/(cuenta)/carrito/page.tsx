import { ShoppingCart } from "lucide-react";
import type { Metadata } from "next";
import { EstadoVacio } from "@/components/EstadoVacio";
import { PageHeader } from "@/components/PageHeader";
import { Seccion } from "@/components/Seccion";

export const metadata: Metadata = { title: "Carrito" };

export default function CarritoPage() {
  return (
    <>
      <PageHeader titulo="Carrito" />
      <Seccion>
        <EstadoVacio
          icono={ShoppingCart}
          titulo="Tu carrito está vacío"
          descripcion="Agrega productos de uno o varios proveedores y envíalos en un solo pedido."
          accion={{ href: "/productos", texto: "Ver catálogo" }}
        />
      </Seccion>
    </>
  );
}
