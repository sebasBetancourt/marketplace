import { Alerta } from '@/components/ui/Alerta'
import { Campo } from '@/components/ui/Campo'
import type { SubpedidoPanel } from '@/features/pedidos/api'
import { formatoCOP } from '@/lib/formato'

import type { Venta } from '@/features/cartera/textos'

// Contado o crédito, plazo y cupo: al confirmar y al registrar en cartera.
export function CamposVenta({ sub, venta, onCambiar }: { sub: SubpedidoPanel; venta: Venta; onCambiar: (v: Venta) => void }) {
  const cupo = sub.condicion.cupo
  const total = sub.totales.total
  const supera = venta.forma === 'credito' && cupo?.disponible != null && total > cupo.disponible
  return (
    <div className="flex flex-col gap-3 text-sm">
      <fieldset className="flex gap-4">
        <legend className="sr-only">Forma de pago</legend>
        {(['contado', 'credito'] as const).map((f) => (
          <label key={f} className="flex items-center gap-1.5">
            <input
              type="radio"
              checked={venta.forma === f}
              onChange={() => onCambiar({ ...venta, forma: f })}
              className="size-4 accent-tinta"
            />
            {f === 'contado' ? 'De contado' : 'A crédito'}
          </label>
        ))}
      </fieldset>
      {venta.forma === 'credito' && (
        <>
          <div className="w-32">
            <Campo
              etiqueta="Plazo (días)"
              inputMode="numeric"
              value={venta.plazo}
              onChange={(e) => onCambiar({ ...venta, plazo: e.target.value.replace(/\D/g, '').slice(0, 3) })}
              ayuda="Corre desde la entrega."
            />
          </div>
          {cupo && (
            <p className="text-xs text-zinc-600">
              {cupo.limite === null
                ? `Sin cupo. Debe ${formatoCOP(cupo.usado)} en esta sucursal.`
                : `Cupo: usado ${formatoCOP(cupo.usado)} de ${formatoCOP(cupo.limite)}.`}
            </p>
          )}
          {supera && (
            <Alerta tipo="aviso">
              Este pedido ({formatoCOP(total)}) supera el cupo disponible ({formatoCOP(cupo!.disponible!)}). Puedes confirmarlo
              igual.
            </Alerta>
          )}
        </>
      )}
    </div>
  )
}
