import type { ButtonHTMLAttributes } from 'react'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variante?: 'primario' | 'secundario' | 'texto'
  cargando?: boolean
}

const estilos = {
  primario: 'bg-marca text-marca-contraste hover:opacity-90',
  secundario: 'border border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50',
  texto: 'text-zinc-600 hover:text-zinc-900 hover:underline',
}

export function Boton({ variante = 'primario', cargando, disabled, className = '', children, ...props }: Props) {
  return (
    <button
      {...props}
      disabled={disabled || cargando}
      aria-busy={cargando || undefined}
      className={`inline-flex items-center justify-center rounded-md px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-60 ${estilos[variante]} ${className}`}
    >
      {cargando ? 'Un momento…' : children}
    </button>
  )
}
