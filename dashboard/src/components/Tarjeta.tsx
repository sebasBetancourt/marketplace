import type { ReactNode } from 'react'

// Contenedor blanco de cada bloque de contenido dentro de una sección.
export function Tarjeta({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-xl border border-zinc-200 bg-white shadow-xs ${className}`}>{children}</section>
}
