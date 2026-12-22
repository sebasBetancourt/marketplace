import { ArrowLeft, List } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Selector } from '@/components/ui/Selector'
import { useMovimientosCaja, type MedioPago, type MovimientoCaja, type OrigenMovimiento } from '@/features/caja/api'
import { conSigno, textoOrigen } from '@/features/caja/textos'
import { formatoFechaHora } from '@/lib/fecha'
import { formatoCOP } from '@/lib/formato'

// A dónde lleva cada documento de origen.
function enlace(m: MovimientoCaja) {
  if (m.venta_id !== null) return `/mostrador/ventas/${m.venta_id}`
  if (m.recibo_id !== null) return `/cartera/recibos/${m.recibo_id}`
  if (m.subpedido_id !== null) return `/pedidos/${m.subpedido_id}`
  if (m.egreso_id !== null) return `/caja/egresos/${m.egreso_id}`
  return null
}

// Todo lo que entró y salió de la caja y de las cuentas (caja:ver).
export function MovimientosPage() {
  const [params, setParams] = useSearchParams()
  const f = {
    medio: (params.get('medio') || undefined) as MedioPago | undefined,
    origen: (params.get('origen') || undefined) as OrigenMovimiento | undefined,
    desde: params.get('desde') || undefined,
    hasta: params.get('hasta') || undefined,
    turno: Number(params.get('turno')) || undefined,
    pagina: Number(params.get('pagina')) || 1,
  }
  const consulta = useMovimientosCaja(f)
  const d = consulta.data
  const poner = (clave: string, valor: string) =>
    setParams((p) => {
      if (valor) p.set(clave, valor)
      else p.delete(clave)
      p.delete('pagina')
      return p
    })

  return (
    <>
      <Link to="/caja" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
        <ArrowLeft className="size-4" aria-hidden="true" /> Caja
      </Link>
      <PageHeader titulo={f.turno ? 'Movimientos del turno' : 'Movimientos de caja'} icono={List} />
      {consulta.isError && <Alerta tipo="error">No pudimos cargar los movimientos. {consulta.error.message}</Alerta>}
      <Tarjeta className="overflow-hidden">
        <div className="grid gap-3 border-b border-zinc-200 p-3 sm:grid-cols-4">
          <Selector etiqueta="Medio" value={f.medio ?? ''} onChange={(e) => poner('medio', e.target.value)}>
            <option value="">Todos</option>
            <option value="efectivo">Efectivo</option>
            <option value="transferencia">Transferencia</option>
          </Selector>
          <Selector etiqueta="Origen" value={f.origen ?? ''} onChange={(e) => poner('origen', e.target.value)}>
            <option value="">Todos</option>
            {Object.entries(textoOrigen).map(([v, t]) => (
              <option key={v} value={v}>
                {t}
              </option>
            ))}
          </Selector>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-zinc-800">Desde</span>
            <input type="date" value={f.desde ?? ''} onChange={(e) => poner('desde', e.target.value)} className="rounded-md border border-zinc-300 px-3 py-2" />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-zinc-800">Hasta</span>
            <input type="date" value={f.hasta ?? ''} onChange={(e) => poner('hasta', e.target.value)} className="rounded-md border border-zinc-300 px-3 py-2" />
          </label>
        </div>
        {!d ? (
          <div className="h-40 animate-pulse" aria-label="Cargando" />
        ) : d.filas.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-zinc-600">No hay movimientos con estos filtros.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-50 text-xs text-zinc-600">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Cuándo</th>
                  <th className="px-4 py-2.5 font-medium">Qué</th>
                  <th className="px-4 py-2.5 font-medium">Dónde</th>
                  <th className="px-4 py-2.5 text-right font-medium">Valor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {d.filas.map((m) => {
                  const a = enlace(m)
                  return (
                    <tr key={m.id}>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        {formatoFechaHora(m.creado_en)}
                        <span className="block text-xs text-zinc-500">{m.creado_por}</span>
                      </td>
                      <td className="px-4 py-2.5">
                        {textoOrigen[m.origen]}
                        <span className="block text-xs text-zinc-600">
                          {a ? (
                            <Link to={a} className="underline">
                              {m.documento}
                            </Link>
                          ) : (
                            m.documento
                          )}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-zinc-600">{m.medio === 'efectivo' ? 'Caja' : m.cuenta}</td>
                      <td className={`px-4 py-2.5 text-right whitespace-nowrap tabular-nums ${m.valor < 0 ? 'text-red-700' : ''}`}>
                        {conSigno(m.valor, formatoCOP)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        {d && d.total > 50 && (
          <div className="flex justify-between border-t border-zinc-200 px-4 py-2 text-sm">
            <button disabled={f.pagina <= 1} onClick={() => setParams((p) => (p.set('pagina', String(f.pagina - 1)), p))} className="disabled:opacity-40">
              Anteriores
            </button>
            <button disabled={f.pagina * 50 >= d.total} onClick={() => setParams((p) => (p.set('pagina', String(f.pagina + 1)), p))} className="disabled:opacity-40">
              Siguientes
            </button>
          </div>
        )}
      </Tarjeta>
    </>
  )
}
