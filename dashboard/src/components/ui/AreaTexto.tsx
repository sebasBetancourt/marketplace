import { useId, type TextareaHTMLAttributes } from 'react'

type Props = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  etiqueta: string
  ayuda?: string
  error?: string
}

export function AreaTexto({ etiqueta, ayuda, error, id, ...props }: Props) {
  const generado = useId()
  const idCampo = id ?? generado
  const idDetalle = `${idCampo}-detalle`
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={idCampo} className="text-sm font-medium text-zinc-800">
        {etiqueta}
      </label>
      <textarea
        {...props}
        id={idCampo}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || ayuda ? idDetalle : undefined}
        className={`min-h-28 rounded-md border bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-marca/50 disabled:bg-zinc-50 disabled:text-zinc-500 ${
          error ? 'border-red-500' : 'border-zinc-300 focus:border-marca-texto'
        }`}
      />
      {(error || ayuda) && (
        <p id={idDetalle} className={`text-xs ${error ? 'text-red-600' : 'text-zinc-500'}`}>
          {error ?? ayuda}
        </p>
      )}
    </div>
  )
}
