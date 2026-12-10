import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

type Props = {
  titulo: string
  icono?: LucideIcon
  // Botones a la derecha del título (por ejemplo, "Agregar producto").
  acciones?: ReactNode
}

// Encabezado compacto de cada sección: ícono, título y acciones.
export function PageHeader({ titulo, icono: Icono, acciones }: Props) {
  return (
    <header className="mb-4 flex min-h-9 items-center justify-between gap-4">
      <h1 className="flex items-center gap-2 text-base font-semibold text-zinc-900">
        {Icono && <Icono className="size-4 text-zinc-600" aria-hidden="true" />}
        {titulo}
      </h1>
      {acciones && <div className="flex items-center gap-2">{acciones}</div>}
    </header>
  )
}
