import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'

// Paginación del kit de admin: "Mostrando 1 a 50 de 120" y páginas numeradas
// con flechas (con puntos suspensivos cuando son muchas).
export function Paginacion({
  pagina,
  porPagina,
  total,
  onCambiar,
}: {
  pagina: number
  porPagina: number
  total: number
  onCambiar: (p: number) => void
}) {
  const paginas = Math.max(1, Math.ceil(total / porPagina))
  if (paginas <= 1) return null
  const desde = (pagina - 1) * porPagina + 1
  const hasta = Math.min(pagina * porPagina, total)
  return (
    <nav className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 px-4 py-3 text-sm" aria-label="Paginación">
      <p className="text-zinc-600">
        Mostrando {desde.toLocaleString('es-CO')} a {hasta.toLocaleString('es-CO')} de {total.toLocaleString('es-CO')}
      </p>
      <div className="flex items-center gap-1">
        <BotonPagina etiqueta="Página anterior" disabled={pagina <= 1} onClick={() => onCambiar(pagina - 1)}>
          <ChevronLeft className="size-4" aria-hidden="true" />
        </BotonPagina>
        {numeros(pagina, paginas).map((n, i) =>
          n === null ? (
            <span key={`p${i}`} className="px-1 text-zinc-400">
              …
            </span>
          ) : (
            <BotonPagina key={n} etiqueta={`Página ${n}`} actual={n === pagina} onClick={() => onCambiar(n)}>
              {n}
            </BotonPagina>
          ),
        )}
        <BotonPagina etiqueta="Página siguiente" disabled={pagina >= paginas} onClick={() => onCambiar(pagina + 1)}>
          <ChevronRight className="size-4" aria-hidden="true" />
        </BotonPagina>
      </div>
    </nav>
  )
}

function BotonPagina({
  children,
  etiqueta,
  actual,
  disabled,
  onClick,
}: {
  children: ReactNode
  etiqueta: string
  actual?: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={etiqueta}
      aria-current={actual ? 'page' : undefined}
      className={`inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-2 tabular-nums transition disabled:opacity-40 ${
        actual ? 'bg-tinta font-semibold text-white shadow-boton-tinta' : 'bg-white text-zinc-700 shadow-boton hover:bg-zinc-50'
      }`}
    >
      {children}
    </button>
  )
}

// 1 … 4 5 6 … 10
function numeros(actual: number, total: number): (number | null)[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  const set = new Set([1, 2, actual - 1, actual, actual + 1, total - 1, total])
  const lista = [...set].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b)
  const res: (number | null)[] = []
  for (let i = 0; i < lista.length; i++) {
    if (i > 0 && lista[i] - lista[i - 1] > 1) res.push(null)
    res.push(lista[i])
  }
  return res
}
