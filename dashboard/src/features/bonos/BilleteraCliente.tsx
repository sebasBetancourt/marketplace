import { useState, type FormEvent } from 'react'
import { Gift } from 'lucide-react'
import { Link } from 'react-router'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { useAjustarBilletera, useBilleteraCliente, type MovimientoBilletera } from '@/features/bonos/api'
import { CampoSucursal } from '@/features/sucursales/CampoSucursal'
import { sucursalPorDefecto, useSucursalActual } from '@/features/sucursales/contexto'
import { formatoFechaHora } from '@/lib/fecha'
import { formatoCOP, formatoMiles } from '@/lib/formato'

const textoTipo: Record<MovimientoBilletera['tipo'], string> = {
  abono: 'Bono ganado',
  uso: 'Usado en pedido',
  devolucion: 'Devuelto',
  vencimiento: 'Venció',
  ajuste: 'Ajuste manual',
}

// Billetera de bonos de la ferretería con la distribuidora: saldo, pendientes,
// historial y ajuste manual (solo la distribuidora, con motivo).
export function BilleteraCliente({ clienteId, puedeAjustar }: { clienteId: number; puedeAjustar: boolean }) {
  const consulta = useBilleteraCliente(clienteId)
  const [ajustando, setAjustando] = useState(false)

  if (consulta.isError) return <Alerta tipo="error">No pudimos cargar la billetera. {consulta.error.message}</Alerta>
  if (!consulta.data) return <div className="h-32 animate-pulse rounded-xl bg-white" aria-label="Cargando billetera" />

  const { saldos, movimientos } = consulta.data
  const saldo = saldos.reduce((a, s) => a + s.saldo, 0)
  const porVencer = saldos.reduce((a, s) => a + s.por_vencer, 0)
  const pendiente = saldos.reduce((a, s) => a + s.pendiente, 0)

  return (
    <Tarjeta className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold">
          <Gift className="size-4" aria-hidden="true" /> Billetera de bonos
        </h2>
        {puedeAjustar && !ajustando && (
          <Boton variante="secundario" onClick={() => setAjustando(true)}>
            Ajustar saldo
          </Boton>
        )}
      </div>
      <dl className="grid grid-cols-3 gap-3 px-4 py-3 text-sm">
        <div>
          <dt className="text-xs text-zinc-500">Saldo disponible</dt>
          <dd className="text-lg font-semibold tabular-nums">{formatoCOP(saldo)}</dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-500">Vence en 15 días</dt>
          <dd className="tabular-nums">{formatoCOP(porVencer)}</dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-500">Por ganar (pedidos abiertos)</dt>
          <dd className="tabular-nums">{formatoCOP(pendiente)}</dd>
        </div>
      </dl>
      {saldos.length > 1 && (
        <ul className="border-t border-zinc-100 px-4 py-2 text-xs text-zinc-600">
          {saldos.map((s) => (
            <li key={s.proveedor_slug}>
              {s.proveedor_nombre}: <span className="tabular-nums">{formatoCOP(s.saldo)}</span>
            </li>
          ))}
        </ul>
      )}
      {ajustando && <FormularioAjuste clienteId={clienteId} alTerminar={() => setAjustando(false)} />}
      {movimientos.length === 0 ? (
        <p className="border-t border-zinc-100 px-4 py-6 text-center text-sm text-zinc-500">Todavía no hay movimientos.</p>
      ) : (
        <ul className="divide-y divide-zinc-100 border-t border-zinc-100">
          {movimientos.map((m) => (
            <li key={m.id} className="flex items-baseline justify-between gap-3 px-4 py-2.5 text-sm">
              <div className="min-w-0">
                <p className="font-medium">
                  {textoTipo[m.tipo]}
                  {m.subpedido_id !== null && (
                    <>
                      {' · '}
                      <Link to={`/pedidos/${m.subpedido_id}`} className="text-marca-texto hover:underline">
                        Pedido #{m.pedido_id}
                      </Link>
                    </>
                  )}
                </p>
                <p className="text-xs text-zinc-500">{formatoFechaHora(m.creado_en)}</p>
                {m.nota && m.tipo !== 'uso' && <p className="text-xs text-zinc-700">{m.nota}</p>}
              </div>
              <p className={`shrink-0 font-semibold tabular-nums ${m.monto > 0 ? 'text-green-800' : 'text-zinc-900'}`}>
                {m.monto > 0 ? '+' : '−'}
                {formatoCOP(Math.abs(m.monto))}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Tarjeta>
  )
}

function FormularioAjuste({ clienteId, alTerminar }: { clienteId: number; alTerminar: () => void }) {
  const ajustar = useAjustarBilletera(clienteId)
  // La billetera es por sucursal: el ajuste va a la elegida (por defecto, la del selector o la principal).
  const sucursal = useSucursalActual()
  const [sucursalId, setSucursalId] = useState<number | undefined>(undefined)
  const elegida = sucursalId ?? sucursalPorDefecto(sucursal)
  const [signo, setSigno] = useState<1 | -1>(1)
  const [monto, setMonto] = useState('')
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState<string | null>(null)

  function enviar(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!monto || Number(monto) <= 0) return setError('Escribe el monto')
    if (!motivo.trim()) return setError('Escribe el motivo: queda en el historial y en la auditoría')
    ajustar.mutate(
      { monto: signo * Number(monto), motivo, sucursal_id: elegida },
      { onSuccess: alTerminar, onError: (err) => setError(err.message) },
    )
  }

  return (
    <form onSubmit={enviar} className="flex flex-col gap-3 border-t border-zinc-100 bg-zinc-50 px-4 py-3">
      <CampoSucursal valor={elegida} onCambiar={setSucursalId} ayuda="El saldo se suma o se resta en la billetera de esta sucursal." />
      <fieldset className="flex gap-4 text-sm">
        <legend className="sr-only">Tipo de ajuste</legend>
        <label className="flex items-center gap-1.5">
          <input type="radio" checked={signo === 1} onChange={() => setSigno(1)} className="accent-zinc-900" /> Sumar
        </label>
        <label className="flex items-center gap-1.5">
          <input type="radio" checked={signo === -1} onChange={() => setSigno(-1)} className="accent-zinc-900" /> Restar
        </label>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <Campo
          etiqueta="Monto"
          inputMode="numeric"
          value={monto === '' ? '' : formatoMiles(Number(monto))}
          onChange={(e) => setMonto(e.target.value.replace(/\D/g, '').slice(0, 9))}
        />
        <Campo etiqueta="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} />
      </div>
      {error && <Alerta tipo="error">{error}</Alerta>}
      <div className="flex gap-2">
        <Boton type="submit" cargando={ajustar.isPending}>
          {signo === 1 ? 'Sumar saldo' : 'Restar saldo'}
        </Boton>
        <Boton type="button" variante="secundario" onClick={alTerminar}>
          Cancelar
        </Boton>
      </div>
    </form>
  )
}
