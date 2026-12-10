import { PreciosSesion } from "@/features/catalogo/PreciosSesion";
import { TarjetaProducto } from "@/features/catalogo/TarjetaProducto";
import { idsConSesion, type ProductoCatalogo } from "@/lib/catalogo";

// Cuadrícula en el catálogo; fila con desplazamiento horizontal en la portada.
export function GrillaProductos({ productos, fila }: { productos: ProductoCatalogo[]; fila?: boolean }) {
  return (
    <PreciosSesion ids={idsConSesion(productos)}>
      <ul
        className={
          fila
            ? "-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2 [&>li]:w-44 [&>li]:shrink-0 [&>li]:snap-start sm:[&>li]:w-52"
            : "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
        }
      >
        {productos.map((p) => (
          <li key={p.id}>
            <TarjetaProducto producto={p} />
          </li>
        ))}
      </ul>
    </PreciosSesion>
  );
}
