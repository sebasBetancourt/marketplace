import { useState } from 'react'
import { LockOpen } from 'lucide-react'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { useAbrirCaja, useSucursalCaja } from '@/features/caja/api'
import { soloPesos } from '@/features/caja/textos'
import { formatoCOP, formatoMiles } from '@/lib/formato'

// La caja cerrada: se abre con la base (el efectivo con que arranca el turno).
// Sugiere lo contado al cerrar el último turno.
export function AbrirCaja({ sugerida, puede, mensaje }: { sugerida: number; puede: boolean; mensaje: string }) {
  const abrir = useAbrirCaja()
  const { nombre, varias } = useSucursalCaja()
  const [base, setBase] = useState<number | null>(sugerida)

  return (
    <Tarjeta className="mx-auto flex max-w-md flex-col gap-3 p-5 text-sm">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <LockOpen className="size-4" aria-hidden="true" /> La caja está cerrada{varias ? ` · ${nombre}` : ''}
      </h2>
      <p className="text-zinc-600">{mensaje}</p>
      {puede ? (
        <>
          <label className="flex flex-col gap-1">
            <span className="font-medium text-zinc-800">Efectivo con que abres</span>
            <span className="flex items-center rounded-md border border-zinc-300 bg-white px-2 focus-within:border-marca-texto focus-within:ring-2 focus-within:ring-marca/50">
              <span className="text-zinc-500">$</span>
              <input
                inputMode="numeric"
                value={base === null ? '' : formatoMiles(base)}
                onChange={(e) => setBase(soloPesos(e.target.value))}
                className="w-full bg-transparent py-2 pl-1 tabular-nums outline-none"
                aria-label="Efectivo con que abres la caja"
              />
            </span>
            {sugerida > 0 && <span className="text-xs text-zinc-500">Al cerrar el último turno se contaron {formatoCOP(sugerida)}.</span>}
          </label>
          {abrir.isError && <Alerta tipo="error">{abrir.error.message}</Alerta>}
          <Boton cargando={abrir.isPending} onClick={() => abrir.mutate(base ?? 0)}>
            Abrir caja
          </Boton>
        </>
      ) : (
        <p className="text-zinc-600">Pídele a quien maneja la caja que la abra.</p>
      )}
    </Tarjeta>
  )
}
