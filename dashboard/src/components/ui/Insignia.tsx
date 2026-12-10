import type { ReactNode } from 'react'

const tonos = {
  verde: 'bg-green-100 text-green-800',
  gris: 'bg-zinc-100 text-zinc-700',
  rojo: 'bg-red-100 text-red-800',
  amarillo: 'bg-amber-100 text-amber-900',
}

export function Insignia({ tono = 'gris', children }: { tono?: keyof typeof tonos; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${tonos[tono]}`}>
      {children}
    </span>
  )
}
