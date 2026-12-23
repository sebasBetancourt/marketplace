import { useId } from 'react'

export type Opcion = { valor: string; texto: string; detalle?: string }

// Lista de opciones dentro de un desplegable: un título en mayúsculas pequeñas
// y casillas (varias) o círculos (una sola), como "TIPO DE ARCHIVO" del kit.
export function Opciones({
  titulo,
  opciones,
  valor,
  onCambiar,
}: {
  titulo?: string
  opciones: Opcion[]
  // Una sola: el valor elegido ('' = ninguno).
  valor: string
  onCambiar: (v: string) => void
}) {
  const nombre = useId()
  return (
    <fieldset className="flex flex-col">
      {titulo && <legend className="px-2 pt-1 pb-1.5 text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">{titulo}</legend>}
      {opciones.map((o) => (
        <label key={o.valor} className="flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-zinc-50">
          <input
            type="radio"
            name={nombre}
            checked={valor === o.valor}
            onChange={() => onCambiar(o.valor)}
            className="mt-0.5 accent-tinta"
          />
          <span>
            {o.texto}
            {o.detalle && <span className="block text-xs text-zinc-500">{o.detalle}</span>}
          </span>
        </label>
      ))}
    </fieldset>
  )
}

// Varias a la vez (casillas).
export function Casillas({
  titulo,
  opciones,
  valores,
  onCambiar,
}: {
  titulo?: string
  opciones: Opcion[]
  valores: string[]
  onCambiar: (v: string[]) => void
}) {
  return (
    <fieldset className="flex flex-col">
      {titulo && <legend className="px-2 pt-1 pb-1.5 text-[11px] font-semibold tracking-wide text-zinc-500 uppercase">{titulo}</legend>}
      {opciones.map((o) => (
        <label key={o.valor} className="flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-zinc-50">
          <input
            type="checkbox"
            checked={valores.includes(o.valor)}
            onChange={(e) => onCambiar(e.target.checked ? [...valores, o.valor] : valores.filter((x) => x !== o.valor))}
            className="mt-0.5 accent-tinta"
          />
          <span>{o.texto}</span>
        </label>
      ))}
    </fieldset>
  )
}

// Pie del panel: quitar el filtro.
export function QuitarFiltro({ onQuitar, visible }: { onQuitar: () => void; visible: boolean }) {
  if (!visible) return null
  return (
    <div className="mt-1 border-t border-zinc-100 px-2 pt-2">
      <button type="button" onClick={onQuitar} className="text-sm font-medium text-zinc-700 hover:text-zinc-900 hover:underline">
        Quitar filtro
      </button>
    </div>
  )
}
