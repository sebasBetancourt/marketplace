import { Selector } from '@/components/ui/Selector'
import { enEfectivo, type Pago } from '@/features/caja/pago'
import { soloPesos } from '@/features/caja/textos'
import { useCuentasBancarias } from '@/features/cartera/api'
import { formatoCOP, formatoMiles } from '@/lib/formato'

// Efectivo, transferencia o los dos a la vez (D6).
const modos: { valor: Pago['modo']; texto: string }[] = [
  { valor: 'efectivo', texto: 'Efectivo' },
  { valor: 'transferencia', texto: 'Transferencia' },
  { valor: 'mixto', texto: 'Los dos' },
]

export function CamposPago({
  total,
  sucursalId,
  valor: p,
  onCambiar,
  conVueltas = false,
}: {
  total: number
  sucursalId?: number
  valor: Pago
  onCambiar: (p: Pago) => void
  conVueltas?: boolean
}) {
  const bancarias = useCuentasBancarias()
  const cuentas = (bancarias.data?.items ?? []).filter((c) => c.activa && (c.sucursal_id === null || c.sucursal_id === sucursalId))
  const efectivo = enEfectivo(p, total)
  const vueltas = p.recibido !== null ? p.recibido - efectivo : null
  const campoPesos =
    'flex items-center rounded-md border border-zinc-300 bg-white px-2 focus-within:border-marca-texto focus-within:ring-2 focus-within:ring-marca/50'

  return (
    <div className="flex flex-col gap-3 text-sm">
      <fieldset className="flex overflow-hidden rounded-lg border border-zinc-300">
        <legend className="sr-only">Medio de pago</legend>
        {modos.map((m) => (
          <label
            key={m.valor}
            className={`flex-1 cursor-pointer border-l border-zinc-300 px-3 py-2 text-center first:border-l-0 ${
              p.modo === m.valor ? 'bg-tinta font-semibold text-white' : 'bg-white text-zinc-700 hover:bg-zinc-50'
            }`}
          >
            <input type="radio" name="modo-pago" className="sr-only" checked={p.modo === m.valor} onChange={() => onCambiar({ ...p, modo: m.valor })} />
            {m.texto}
          </label>
        ))}
      </fieldset>

      {p.modo === 'mixto' && (
        <label className="flex flex-col gap-1">
          <span className="font-medium text-zinc-800">En efectivo</span>
          <span className={campoPesos}>
            <span className="text-zinc-500">$</span>
            <input
              inputMode="numeric"
              value={p.efectivo === null ? '' : formatoMiles(p.efectivo)}
              onChange={(e) => onCambiar({ ...p, efectivo: soloPesos(e.target.value) })}
              aria-label="Parte en efectivo"
              className="w-full bg-transparent py-2 pl-1 tabular-nums outline-none"
            />
          </span>
          <span className="text-xs text-zinc-500">
            Por transferencia: {formatoCOP(Math.max(total - (p.efectivo ?? 0), 0))}
          </span>
        </label>
      )}

      {p.modo !== 'efectivo' && (
        <Selector etiqueta="Cuenta de la transferencia" value={p.cuenta} onChange={(e) => onCambiar({ ...p, cuenta: e.target.value })}>
          <option value="">Elige la cuenta</option>
          {cuentas.map((c) => (
            <option key={c.id} value={c.id}>
              {c.banco} {c.numero.slice(-4).padStart(8, '*')}
            </option>
          ))}
        </Selector>
      )}
      {p.modo !== 'efectivo' && bancarias.isSuccess && cuentas.length === 0 && (
        <p className="text-xs text-zinc-600">Esta sucursal no tiene cuentas bancarias. El dueño las agrega en Cartera.</p>
      )}

      {conVueltas && efectivo > 0 && (
        <label className="flex flex-col gap-1">
          <span className="font-medium text-zinc-800">Recibido en efectivo (opcional)</span>
          <span className={campoPesos}>
            <span className="text-zinc-500">$</span>
            <input
              inputMode="numeric"
              value={p.recibido === null ? '' : formatoMiles(p.recibido)}
              onChange={(e) => onCambiar({ ...p, recibido: soloPesos(e.target.value) })}
              aria-label="Recibido en efectivo"
              placeholder={formatoMiles(efectivo)}
              className="w-full bg-transparent py-2 pl-1 tabular-nums outline-none"
            />
          </span>
          {vueltas !== null && (
            <span className={`text-sm font-semibold ${vueltas < 0 ? 'text-red-700' : 'text-zinc-900'}`}>
              {vueltas < 0 ? `Faltan ${formatoCOP(-vueltas)}` : `Vueltas: ${formatoCOP(vueltas)}`}
            </span>
          )}
        </label>
      )}
    </div>
  )
}
