import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

// Contenedor blanco de cada bloque de contenido dentro de una sección: sin
// borde, con la sombra fina del kit de admin (docs/diseno.md).
export function Tarjeta({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-xl bg-white shadow-tarjeta ${className}`}>{children}</section>
}

// Ícono del encabezado de una tarjeta o métrica: cuadrito con fondo suave.
export function IconoTarjeta({ icono: Icono, tono = 'neutro' }: { icono: LucideIcon; tono?: 'neutro' | 'marca' | 'tinta' }) {
  const tonos = { neutro: 'bg-zinc-100 text-zinc-700', marca: 'bg-red-50 text-marca', tinta: 'bg-tinta text-white' }
  return (
    <span className={`inline-flex size-6 shrink-0 items-center justify-center rounded-md ${tonos[tono]}`}>
      <Icono className="size-3.5" aria-hidden="true" />
    </span>
  )
}

// Encabezado de tarjeta: ícono, título, un dato a la derecha ("Mostrando 1–5
// de 10") y acciones (flechas de página, "Ver todos").
export function EncabezadoTarjeta({
  icono,
  titulo,
  detalle,
  acciones,
}: {
  icono?: LucideIcon
  titulo: string
  detalle?: ReactNode
  acciones?: ReactNode
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-zinc-100 px-4 py-3">
      <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-zinc-900">
        {icono && <IconoTarjeta icono={icono} />}
        <span className="truncate">{titulo}</span>
      </h2>
      {(detalle || acciones) && (
        <div className="flex shrink-0 items-center gap-2 text-xs text-zinc-500">
          {detalle}
          {acciones}
        </div>
      )}
    </div>
  )
}
