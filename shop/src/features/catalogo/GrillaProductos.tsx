import { Carrusel } from "@/components/Carrusel";
import { PreciosSesion } from "@/features/catalogo/PreciosSesion";
import { TarjetaProducto } from "@/features/catalogo/TarjetaProducto";
import { idsConSesion, type ProductoCatalogo } from "@/lib/catalogo";

// Cuadrícula en el catálogo; carrusel con flechas en la portada y la ficha.
export function GrillaProductos({
  productos,
  fila,
  etiqueta = "Productos",
}: {
  productos: ProductoCatalogo[];
  fila?: boolean;
  etiqueta?: string;
}) {
  const tarjetas = productos.map((p) => (
    <li key={p.id} className={fila ? "w-44 shrink-0 snap-start sm:w-52" : undefined}>
      <TarjetaProducto producto={p} />
    </li>
  ));
  return (
    <PreciosSesion ids={idsConSesion(productos)}>
      {fila ? (
        <Carrusel etiqueta={etiqueta}>{tarjetas}</Carrusel>
      ) : (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{tarjetas}</ul>
      )}
    </PreciosSesion>
  );
}
