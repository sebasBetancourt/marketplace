import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react'
import type { ReactNode } from 'react'

type Props = {
  tipo?: 'error' | 'aviso' | 'info' | 'exito'
  children: ReactNode
  // Si se puede cerrar (banner informativo): muestra la X.
  onCerrar?: () => void
}

// Banner del kit de admin: ícono a la izquierda, mensaje (con su enlace de
// acción, si lo hay) y, opcional, la X para cerrarlo.
const estilos = {
  error: { caja: 'border-red-200 bg-red-50 text-red-900', icono: CircleAlert, color: 'text-red-700' },
  aviso: { caja: 'border-amber-200 bg-amber-50 text-amber-950', icono: TriangleAlert, color: 'text-amber-700' },
  info: { caja: 'border-zinc-200 bg-white text-zinc-800', icono: Info, color: 'text-zinc-600' },
  exito: { caja: 'border-green-200 bg-green-50 text-green-900', icono: CircleCheck, color: 'text-green-700' },
}

export function Alerta({ tipo = 'info', children, onCerrar }: Props) {
  const e = estilos[tipo]
  const Icono = e.icono
  return (
    <div
      role={tipo === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm shadow-xs ${e.caja}`}
    >
      <Icono className={`mt-0.5 size-4 shrink-0 ${e.color}`} aria-hidden="true" />
      <div className="min-w-0 flex-1 [&_a]:font-medium [&_a]:underline">{children}</div>
      {onCerrar && (
        <button onClick={onCerrar} aria-label="Cerrar aviso" className="-m-1 rounded p-1 text-current opacity-70 hover:bg-black/5 hover:opacity-100">
          <X className="size-4" aria-hidden="true" />
        </button>
      )}
    </div>
  )
}
