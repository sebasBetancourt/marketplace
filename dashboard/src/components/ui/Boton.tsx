import type { ButtonHTMLAttributes } from 'react'
import { claseBoton, type TamanoBoton, type VarianteBoton } from '@/components/ui/claseBoton'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  // primario (negro): la acción principal de la pantalla, una por vista.
  // secundario (blanco con relieve): el resto de acciones.
  // marca (rojo): solo para destacar algo de S.T.A.R, con moderación.
  // peligro: borrar, anular o rechazar (siempre con confirmación).
  // texto: acciones de bajo peso dentro de tarjetas y tablas.
  variante?: VarianteBoton
  tamano?: TamanoBoton
  cargando?: boolean
}

export function Boton({ variante = 'primario', tamano = 'mediano', cargando, disabled, className = '', children, ...props }: Props) {
  return (
    <button
      {...props}
      disabled={disabled || cargando}
      aria-busy={cargando || undefined}
      className={`${claseBoton(variante, tamano)} ${className}`}
    >
      {cargando ? 'Un momento…' : children}
    </button>
  )
}
