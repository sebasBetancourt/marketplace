import { Check, ChevronsUpDown, Warehouse } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useSucursalActual } from '@/features/sucursales/contexto'

// Cambio de sucursal en la barra lateral, al estilo del cambio de tienda de
// Shopify. Filtra las pantallas del panel. Con una sola sucursal no se muestra.
export function SelectorSucursal({ compacto }: { compacto: boolean }) {
  const { sucursales, actual, elegir } = useSucursalActual()
  const [abierto, setAbierto] = useState(false)
  const caja = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!abierto) return
    function fuera(e: MouseEvent) {
      if (!caja.current?.contains(e.target as Node)) setAbierto(false)
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') setAbierto(false)
    }
    document.addEventListener('mousedown', fuera)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('mousedown', fuera)
      document.removeEventListener('keydown', escape)
    }
  }, [abierto])

  if (sucursales.length < 2) return null
  const nombre = actual?.nombre ?? 'Todas las sucursales'

  const opcion = (id: number | null, texto: string, detalle?: string) => {
    const activa = (actual?.id ?? null) === id
    return (
      <li key={id ?? 'todas'}>
        <button
          role="menuitemradio"
          aria-checked={activa}
          onClick={() => {
            elegir(id)
            setAbierto(false)
          }}
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-zinc-800 hover:bg-zinc-100"
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate">{texto}</span>
            {detalle && <span className="block truncate text-xs text-zinc-500">{detalle}</span>}
          </span>
          {activa && <Check className="size-4 shrink-0" aria-hidden="true" />}
        </button>
      </li>
    )
  }

  return (
    <div ref={caja} className="relative mb-3">
      <button
        onClick={() => setAbierto((a) => !a)}
        aria-haspopup="menu"
        aria-expanded={abierto}
        title={compacto ? nombre : undefined}
        className={`flex w-full items-center gap-2 rounded-lg bg-white/10 px-2.5 py-2 text-left text-sm text-white hover:bg-white/15 ${
          compacto ? 'md:justify-center md:px-0' : ''
        }`}
      >
        <Warehouse className="size-4 shrink-0 text-marca" aria-hidden="true" />
        <span className={`min-w-0 flex-1 truncate font-medium ${compacto ? 'md:sr-only' : ''}`}>
          <span className="sr-only">Sucursal: </span>
          {nombre}
        </span>
        {!compacto && <ChevronsUpDown className="size-4 shrink-0 text-zinc-400" aria-hidden="true" />}
      </button>
      {abierto && (
        <ul
          role="menu"
          aria-label="Elegir sucursal"
          className="absolute top-full left-0 z-50 mt-1 max-h-80 w-60 overflow-y-auto rounded-lg bg-white p-1 shadow-lg ring-1 ring-black/5"
        >
          {opcion(null, 'Todas las sucursales')}
          <li role="separator" className="my-1 border-t border-zinc-100" />
          {sucursales.map((s) => opcion(s.id, s.nombre, s.activa ? s.ciudad : `${s.ciudad} · desactivada`))}
        </ul>
      )}
    </div>
  )
}
