import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Tarjeta } from '@/components/Tarjeta'

type Props = {
  icono: LucideIcon
  titulo: string
  descripcion: string
  // Botón principal. Si la acción todavía no existe, se usa `proximamente`
  // en lugar de un botón que no hace nada.
  accion?: ReactNode
  proximamente?: boolean
  pie?: ReactNode
}

// Estado vacío de una sección: qué es, por qué está vacía y cómo empezar.
export function EstadoVacio({ icono: Icono, titulo, descripcion, accion, proximamente, pie }: Props) {
  return (
    <>
      <Tarjeta className="px-6 py-14">
        <div className="mx-auto flex max-w-md flex-col items-center text-center">
          {/* Ilustración: el ícono sobre un círculo gris con media luna amarilla. */}
          <div className="relative mb-6 size-36 overflow-hidden rounded-full bg-zinc-100" aria-hidden="true">
            <div className="absolute inset-x-0 bottom-0 h-1/3 bg-marca" />
            <div className="absolute inset-x-8 top-7 bottom-7 flex items-center justify-center rounded-lg border border-zinc-200 bg-white shadow-sm">
              <Icono className="size-10 text-tinta" strokeWidth={1.5} />
            </div>
          </div>
          <h2 className="text-base font-semibold text-zinc-900">{titulo}</h2>
          <p className="mt-2 text-sm text-zinc-600">{descripcion}</p>
          {accion && <div className="mt-5">{accion}</div>}
          {proximamente && (
            <span className="mt-5 rounded-full bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-600">Disponible pronto</span>
          )}
        </div>
      </Tarjeta>
      {pie && <div className="mt-5 text-center text-sm">{pie}</div>}
    </>
  )
}
