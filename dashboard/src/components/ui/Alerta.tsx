import type { ReactNode } from 'react'

type Props = {
  tipo?: 'error' | 'aviso' | 'info'
  children: ReactNode
}

const estilos = {
  error: 'border-red-200 bg-red-50 text-red-800',
  aviso: 'border-amber-200 bg-amber-50 text-amber-900',
  info: 'border-zinc-200 bg-zinc-50 text-zinc-700',
}

export function Alerta({ tipo = 'info', children }: Props) {
  return (
    <div role={tipo === 'error' ? 'alert' : 'status'} className={`rounded-md border px-3 py-2 text-sm ${estilos[tipo]}`}>
      {children}
    </div>
  )
}
