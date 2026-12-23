import type { ButtonHTMLAttributes } from 'react'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  // primario (negro): la acción principal de la pantalla.
  // marca (amarillo): solo para destacar algo de S.T.A.R, con moderación.
  variante?: 'primario' | 'marca' | 'secundario' | 'texto'
  cargando?: boolean
}

const estilos = {
  primario: 'bg-tinta font-semibold text-white shadow-sm hover:bg-tinta-hover',
  marca: 'bg-marca font-semibold text-marca-contraste hover:bg-marca-hover',
  secundario: 'border border-zinc-300 bg-white font-medium text-zinc-800 shadow-xs hover:bg-zinc-50',
  texto: 'text-zinc-600 hover:text-zinc-900 hover:underline',
}

export function Boton({ variante = 'primario', cargando, disabled, className = '', children, ...props }: Props) {
  return (
    <button
      {...props}
      disabled={disabled || cargando}
      aria-busy={cargando || undefined}
      className={`inline-flex items-center justify-center rounded-lg px-3.5 py-2 font-titulo text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marca disabled:cursor-not-allowed disabled:opacity-60 ${estilos[variante]} ${className}`}
    >
      {cargando ? 'Un momento…' : children}
    </button>
  )
}
