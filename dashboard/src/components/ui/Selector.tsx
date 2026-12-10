import { useId, type SelectHTMLAttributes } from 'react'

type Props = SelectHTMLAttributes<HTMLSelectElement> & {
  etiqueta: string
  ayuda?: string
  error?: string
}

export function Selector({ etiqueta, ayuda, error, id, children, ...props }: Props) {
  const generado = useId()
  const idCampo = id ?? generado
  const idDetalle = `${idCampo}-detalle`
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={idCampo} className="text-sm font-medium text-zinc-800">
        {etiqueta}
      </label>
      <select
        {...props}
        id={idCampo}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || ayuda ? idDetalle : undefined}
        className={`rounded-md border bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-marca/50 disabled:bg-zinc-50 disabled:text-zinc-500 ${
          error ? 'border-red-500' : 'border-zinc-300 focus:border-marca-texto'
        }`}
      >
        {children}
      </select>
      {(error || ayuda) && (
        <p id={idDetalle} className={`text-xs ${error ? 'text-red-600' : 'text-zinc-500'}`}>
          {error ?? ayuda}
        </p>
      )}
    </div>
  )
}
