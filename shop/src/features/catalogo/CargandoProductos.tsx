// Esqueleto de la cuadrícula mientras llegan los productos.
export function CargandoProductos({ cantidad = 10 }: { cantidad?: number }) {
  return (
    <div aria-label="Cargando productos" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {Array.from({ length: cantidad }, (_, i) => (
        <div key={i} className="rounded-lg border border-zinc-200 p-3">
          <div className="mb-3 aspect-square animate-pulse rounded-md bg-zinc-100" />
          <div className="mb-1.5 h-4 animate-pulse rounded bg-zinc-200" />
          <div className="mb-3 h-3 w-2/3 animate-pulse rounded bg-zinc-100" />
          <div className="h-6 w-1/2 animate-pulse rounded bg-zinc-200" />
        </div>
      ))}
    </div>
  );
}
