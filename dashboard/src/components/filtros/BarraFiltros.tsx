import type { ReactNode } from 'react'
import { Search, X } from 'lucide-react'

// Fila de búsqueda y filtros sobre una tabla (patrón del kit de admin):
// buscador a la izquierda, botones de filtro y orden a la derecha y, debajo,
// los filtros aplicados como etiquetas que se quitan con la X.
export function BarraFiltros({
  texto,
  onTexto,
  placeholder,
  filtros,
  activos = [],
  onLimpiar,
}: {
  texto: string
  onTexto: (v: string) => void
  placeholder: string
  filtros?: ReactNode
  activos?: { clave: string; texto: string; onQuitar: () => void }[]
  onLimpiar?: () => void
}) {
  return (
    <div className="flex flex-col gap-2 border-b border-zinc-100 p-3">
      <div className="flex flex-col gap-2 md:flex-row md:items-center">
        <label className="flex h-8 flex-1 items-center gap-2 rounded-lg bg-white px-2.5 text-sm shadow-boton focus-within:ring-2 focus-within:ring-tinta">
          <Search className="size-4 shrink-0 text-zinc-500" aria-hidden="true" />
          <input
            type="search"
            value={texto}
            onChange={(e) => onTexto(e.target.value)}
            placeholder={placeholder}
            aria-label={placeholder}
            className="w-full bg-transparent outline-none placeholder:text-zinc-500"
          />
          {texto && (
            <button type="button" onClick={() => onTexto('')} aria-label="Borrar búsqueda" className="rounded p-0.5 text-zinc-500 hover:bg-zinc-100">
              <X className="size-3.5" aria-hidden="true" />
            </button>
          )}
        </label>
        {filtros && <div className="flex flex-wrap items-center gap-2">{filtros}</div>}
      </div>
      {activos.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Filtros aplicados">
          {activos.map((a) => (
            <span key={a.clave} className="inline-flex items-center gap-1 rounded-md bg-zinc-100 py-0.5 pr-1 pl-2 text-xs font-medium text-zinc-800">
              {a.texto}
              <button type="button" onClick={a.onQuitar} aria-label={`Quitar ${a.texto}`} className="rounded p-0.5 hover:bg-zinc-200">
                <X className="size-3" aria-hidden="true" />
              </button>
            </span>
          ))}
          {onLimpiar && (
            <button type="button" onClick={onLimpiar} className="ml-1 text-xs font-medium text-zinc-600 hover:text-zinc-900 hover:underline">
              Limpiar todo
            </button>
          )}
        </div>
      )}
    </div>
  )
}
