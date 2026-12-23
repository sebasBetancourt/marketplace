import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'

// Botón de filtro con su panel (patrón del kit de admin): "Forma de pago ▾".
// Activo, muestra lo elegido ("Forma de pago: Crédito") con borde negro. Se
// cierra al hacer clic afuera o con Escape (y el foco vuelve al botón).
export function Desplegable({
  etiqueta,
  resumen,
  icono,
  children,
  alinear = 'izquierda',
  ancho = 'w-60',
}: {
  etiqueta: string
  // Lo elegido, para mostrarlo en el botón; vacío = sin filtro.
  resumen?: string
  icono?: ReactNode
  children: ReactNode | ((cerrar: () => void) => ReactNode)
  alinear?: 'izquierda' | 'derecha'
  ancho?: string
}) {
  const [abierto, setAbierto] = useState(false)
  const caja = useRef<HTMLDivElement>(null)
  const boton = useRef<HTMLButtonElement>(null)
  const id = useId()

  useEffect(() => {
    if (!abierto) return
    function fuera(e: MouseEvent) {
      if (caja.current && !caja.current.contains(e.target as Node)) setAbierto(false)
    }
    function tecla(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setAbierto(false)
        boton.current?.focus()
      }
    }
    document.addEventListener('mousedown', fuera)
    document.addEventListener('keydown', tecla)
    return () => {
      document.removeEventListener('mousedown', fuera)
      document.removeEventListener('keydown', tecla)
    }
  }, [abierto])

  const activo = !!resumen
  const cerrar = () => setAbierto(false)
  return (
    <div ref={caja} className="relative">
      <button
        ref={boton}
        type="button"
        onClick={() => setAbierto((a) => !a)}
        aria-expanded={abierto}
        aria-controls={id}
        className={`inline-flex h-8 max-w-64 items-center gap-1.5 rounded-lg bg-white px-2.5 text-sm whitespace-nowrap shadow-boton transition hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marca ${
          activo || abierto ? 'ring-2 ring-tinta' : ''
        }`}
      >
        {icono}
        <span className={`truncate ${activo ? 'font-medium' : 'text-zinc-700'}`}>
          {etiqueta}
          {activo && <span className="font-semibold text-zinc-900">: {resumen}</span>}
        </span>
        <ChevronDown className={`size-4 shrink-0 text-zinc-500 transition ${abierto ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {abierto && (
        <div
          id={id}
          role="dialog"
          aria-label={etiqueta}
          className={`absolute top-full z-30 mt-1.5 ${ancho} rounded-xl bg-white p-2 shadow-popover ${alinear === 'derecha' ? 'right-0' : 'left-0'}`}
        >
          {typeof children === 'function' ? children(cerrar) : children}
        </div>
      )}
    </div>
  )
}
