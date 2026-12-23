import { useState } from 'react'
import { ArrowLeft, Printer, Wallet } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { Insignia } from '@/components/ui/Insignia'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import {
  useAnularCuenta,
  useAplicarSaldoFavor,
  useDevolverSaldoFavor,
  useEstadoCuenta,
  type CuentaEstado,
  type EstadoCuentaSucursal,
  useCuentasBancarias,
} from '@/features/cartera/api'
import { RegistrarPago } from '@/features/cartera/RegistrarPago'
import { formatoDia, nombreCuenta, textoEstadoCuenta, textoMovimientoFavor } from '@/features/cartera/textos'
import { esErrorApi } from '@/lib/api/errores'
import { formatoFechaHora } from '@/lib/fecha'
import { formatoCOP, formatoMiles } from '@/lib/formato'

// Estado de cuenta de un cliente, por sucursal: lo que debe, sus pagos y su
// saldo a favor. Se imprime desde el navegador (D9).
export function EstadoCuentaPage() {
  const { id } = useParams()
  const consulta = useEstadoCuenta(Number(id))
  const navigate = useNavigate()

  const volver = (
    <button
      onClick={() => navigate(-1)}
      className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900 print:hidden"
    >
      <ArrowLeft className="size-4" aria-hidden="true" /> Volver
    </button>
  )
  if (consulta.isError) {
    return (
      <>
        {volver}
        {esErrorApi(consulta.error, 404) ? (
          <EstadoVacio icono={Wallet} titulo="No encontramos este cliente" descripcion="Puede que no sea cliente de tus sucursales." />
        ) : (
          <Alerta tipo="error">No pudimos cargar el estado de cuenta. {consulta.error.message}</Alerta>
        )}
      </>
    )
  }
  const e = consulta.data
  if (!e) return <div className="h-64 animate-pulse rounded-xl bg-white" aria-label="Cargando estado de cuenta" />

  return (
    <>
      {volver}
      <PageHeader
        titulo={`Estado de cuenta · ${e.razon_social}`}
        icono={Wallet}
        acciones={
          <Boton variante="secundario" onClick={() => window.print()} className="print:hidden">
            <Printer className="mr-1.5 size-4" aria-hidden="true" /> Imprimir
          </Boton>
        }
      />
      <p className="mb-4 text-sm text-zinc-600">
        {e.documento && <>{e.documento} · </>}Corte al {formatoDia(e.fecha)} ·{' '}
        <Link to={`/clientes/${e.cliente_id}`} className="text-marca-texto hover:underline print:hidden">
          Ficha del cliente
        </Link>
      </p>
      {e.sucursales.length === 0 ? (
        <Tarjeta className="px-4 py-10 text-center text-sm text-zinc-500">
          Este cliente no tiene cuentas, pagos ni saldo a favor todavía.
          <RegistrarPagoSiPuede clienteId={e.cliente_id} sucursal={null} />
        </Tarjeta>
      ) : (
        <div className="flex flex-col gap-6">
          {e.sucursales.map((s) => (
            <Sucursal key={s.sucursal_id} clienteId={e.cliente_id} s={s} varias={e.sucursales.length > 1} />
          ))}
        </div>
      )}
    </>
  )
}

function RegistrarPagoSiPuede({ clienteId, sucursal }: { clienteId: number; sucursal: EstadoCuentaSucursal | null }) {
  const usuario = useUsuario()
  const [abierto, setAbierto] = useState(false)
  if (!gestionaEnCuenta(usuario, 'cartera:gestionar')) return null
  if (!abierto) {
    return (
      <Boton className="mt-3 print:hidden" onClick={() => setAbierto(true)}>
        Registrar pago
      </Boton>
    )
  }
  return <RegistrarPago clienteId={clienteId} sucursal={sucursal} alCancelar={() => setAbierto(false)} />
}

function Sucursal({ clienteId, s, varias }: { clienteId: number; s: EstadoCuentaSucursal; varias: boolean }) {
  const usuario = useUsuario()
  const gestiona = gestionaEnCuenta(usuario, 'cartera:gestionar')
  const abiertas = s.cuentas.filter((c) => c.estado !== 'pagada' && c.estado !== 'anulada')
  const cerradas = s.cuentas.filter((c) => c.estado === 'pagada' || c.estado === 'anulada')

  return (
    <section className="flex flex-col gap-3 print:break-inside-avoid">
      {varias && <h2 className="text-sm font-semibold text-zinc-700">{s.sucursal}</h2>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Dato titulo="Saldo" valor={formatoCOP(s.saldo)} fuerte />
        <Dato titulo="Vencido" valor={formatoCOP(s.vencido)} rojo={s.vencido > 0} />
        <Dato titulo="Saldo a favor" valor={formatoCOP(s.saldo_favor)} />
        <Dato
          titulo={s.forma_pago === 'credito' ? `Cupo · crédito a ${s.plazo_dias ?? '—'} días` : 'Cupo'}
          valor={s.cupo?.limite != null ? `${formatoCOP(s.cupo.disponible ?? 0)} disponible` : 'Sin cupo'}
          pie={s.cupo?.limite != null ? `de ${formatoCOP(s.cupo.limite)}` : undefined}
        />
      </div>

      <Tarjeta className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
          <h3 className="text-sm font-semibold">Cuentas por cobrar</h3>
        </div>
        {abiertas.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-zinc-500">No debe nada en esta sucursal.</p>
        ) : (
          <TablaCuentas cuentas={abiertas} saldoFavor={s.saldo_favor} gestiona={gestiona} />
        )}
        <div className="border-t border-zinc-100 px-4 pb-4">
          <RegistrarPagoSiPuede clienteId={clienteId} sucursal={s} />
        </div>
      </Tarjeta>

      {s.recibos.length > 0 && (
        <Tarjeta className="overflow-hidden">
          <h3 className="border-b border-zinc-200 px-4 py-3 text-sm font-semibold">Pagos</h3>
          <ul className="divide-y divide-zinc-100 text-sm">
            {s.recibos.map((r) => (
              <li key={r.id} className={`flex items-baseline justify-between gap-3 px-4 py-2.5 ${r.anulado ? 'text-zinc-400' : ''}`}>
                <div>
                  <Link to={`/cartera/recibos/${r.id}`} className="font-medium text-zinc-900 hover:underline">
                    {r.numero}
                  </Link>{' '}
                  · {formatoDia(r.fecha)} · {r.medio === 'efectivo' ? 'Efectivo' : `Transferencia${r.cuenta ? ` a ${r.cuenta}` : ''}`}
                  {r.anulado && (
                    <span className="ml-2">
                      <Insignia tono="gris">Anulado</Insignia>
                    </span>
                  )}
                </div>
                <span className={`tabular-nums ${r.anulado ? 'line-through' : 'font-semibold'}`}>{formatoCOP(r.valor)}</span>
              </li>
            ))}
          </ul>
        </Tarjeta>
      )}

      {cerradas.length > 0 && (
        <details className="rounded-xl border border-zinc-200 bg-white text-sm">
          <summary className="cursor-pointer px-4 py-3 font-semibold">Cuentas pagadas y anuladas ({cerradas.length})</summary>
          <ul className="divide-y divide-zinc-100 border-t border-zinc-100">
            {cerradas.map((c) => (
              <li key={c.id} className="flex items-baseline justify-between gap-3 px-4 py-2.5">
                <span>
                  {nombreCuenta(c)} · {formatoDia(c.fecha)}{' '}
                  <Insignia tono={textoEstadoCuenta[c.estado].tono}>{textoEstadoCuenta[c.estado].texto}</Insignia>
                  {c.motivo_anulacion && <span className="block text-xs text-zinc-500">{c.motivo_anulacion}</span>}
                </span>
                <span className="flex items-baseline gap-3">
                  <span className="tabular-nums">{formatoCOP(c.total)}</span>
                  {c.estado === 'pagada' && (
                    <Link to={`/cartera/cuentas/${c.id}/pago-final`} className="text-marca-texto hover:underline print:hidden">
                      Recibo de pago final
                    </Link>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {(s.movimientos_saldo_favor.length > 0 || s.saldo_favor > 0) && (
        <SaldoAFavor clienteId={clienteId} s={s} gestiona={gestiona} />
      )}
    </section>
  )
}

function Dato({ titulo, valor, pie, fuerte, rojo }: { titulo: string; valor: string; pie?: string; fuerte?: boolean; rojo?: boolean }) {
  return (
    <Tarjeta className="p-3">
      <p className="text-xs text-zinc-500">{titulo}</p>
      <p className={`tabular-nums ${fuerte ? 'text-lg font-semibold' : 'font-medium'} ${rojo ? 'text-red-700' : ''}`}>{valor}</p>
      {pie && <p className="text-xs text-zinc-500">{pie}</p>}
    </Tarjeta>
  )
}

function TablaCuentas({ cuentas, saldoFavor, gestiona }: { cuentas: CuentaEstado[]; saldoFavor: number; gestiona: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="bg-zinc-50 text-xs text-zinc-600">
          <tr>
            <th scope="col" className="px-4 py-2.5 font-medium">Cuenta</th>
            <th scope="col" className="px-4 py-2.5 font-medium">Vence</th>
            <th scope="col" className="px-4 py-2.5 text-right font-medium">Total</th>
            <th scope="col" className="px-4 py-2.5 text-right font-medium">Saldo</th>
            {gestiona && <th scope="col" className="px-4 py-2.5 print:hidden"><span className="sr-only">Acciones</span></th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">
          {cuentas.map((c) => (
            <FilaCuenta key={c.id} c={c} saldoFavor={saldoFavor} gestiona={gestiona} />
          ))}
        </tbody>
      </table>
    </div>
  )
}

function FilaCuenta({ c, saldoFavor, gestiona }: { c: CuentaEstado; saldoFavor: number; gestiona: boolean }) {
  const [accion, setAccion] = useState<'anular' | null>(null)
  const [motivo, setMotivo] = useState('')
  const anular = useAnularCuenta()
  const aplicar = useAplicarSaldoFavor()
  const error = anular.error ?? aplicar.error

  return (
    <>
      <tr>
        <td className="px-4 py-3">
          {c.subpedido_id !== null ? (
            <Link to={`/pedidos/${c.subpedido_id}`} className="font-medium text-zinc-900 hover:underline">
              {nombreCuenta(c)}
            </Link>
          ) : (
            <span className="font-medium">{nombreCuenta(c)}</span>
          )}
          <p className="text-xs text-zinc-500">{formatoDia(c.fecha)}</p>
        </td>
        <td className="px-4 py-3">
          <Insignia tono={textoEstadoCuenta[c.estado].tono}>{textoEstadoCuenta[c.estado].texto}</Insignia>
          <p className="text-xs text-zinc-500">
            {c.vence_en ? formatoDia(c.vence_en) : `${c.plazo_dias ?? '—'} días después de entregar`}
          </p>
          {c.bono_en_riesgo && (
            <p className="mt-1 text-xs text-amber-800">
              Pierde {formatoCOP(c.bono_en_riesgo.valor)} de bono si no paga hasta el {formatoDia(c.bono_en_riesgo.fecha_limite)}
            </p>
          )}
        </td>
        <td className="px-4 py-3 text-right tabular-nums text-zinc-600">{formatoCOP(c.total)}</td>
        <td className="px-4 py-3 text-right font-semibold tabular-nums">
          {formatoCOP(c.saldo)}
          {c.interes_propuesto && (
            <Link to="/cartera/intereses" className="block text-xs font-normal text-red-700 hover:underline print:hidden">
              + {formatoCOP(c.interes_propuesto.valor)} de mora por aprobar
            </Link>
          )}
        </td>
        {gestiona && (
          <td className="px-4 py-3 text-right whitespace-nowrap print:hidden">
            {saldoFavor > 0 && (
              <Boton variante="texto" cargando={aplicar.isPending} onClick={() => aplicar.mutate({ cuenta_id: c.id })}>
                Usar saldo a favor
              </Boton>
            )}
            {c.saldo === c.total && accion === null && (
              <Boton variante="texto" onClick={() => setAccion('anular')}>
                Anular
              </Boton>
            )}
          </td>
        )}
      </tr>
      {(accion === 'anular' || error) && (
        <tr className="print:hidden">
          <td colSpan={5} className="bg-zinc-50 px-4 py-3">
            {error && <Alerta tipo="error">{error.message}</Alerta>}
            {accion === 'anular' && (
              <div className="mt-2 flex flex-wrap items-end gap-2">
                <div className="min-w-64 flex-1">
                  <Campo
                    etiqueta="Motivo de la anulación"
                    value={motivo}
                    onChange={(e) => setMotivo(e.target.value)}
                    maxLength={300}
                    ayuda="Por ejemplo: se confirmó a crédito por error. Queda en la auditoría."
                  />
                </div>
                <Boton
                  className="!bg-red-700 hover:!bg-red-800"
                  cargando={anular.isPending}
                  onClick={() => anular.mutate({ id: c.id, motivo }, { onSuccess: () => setAccion(null) })}
                >
                  Anular cuenta
                </Boton>
                <Boton variante="secundario" onClick={() => setAccion(null)}>
                  Cancelar
                </Boton>
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  )
}

function SaldoAFavor({ clienteId, s, gestiona }: { clienteId: number; s: EstadoCuentaSucursal; gestiona: boolean }) {
  const [devolviendo, setDevolviendo] = useState(false)
  const devolver = useDevolverSaldoFavor()
  const [monto, setMonto] = useState('')
  const [medio, setMedio] = useState<'efectivo' | 'transferencia'>('efectivo')
  const [cuenta, setCuenta] = useState('')
  const [motivo, setMotivo] = useState('')
  const bancarias = useCuentasBancarias(devolviendo)
  const cuentas = (bancarias.data?.items ?? []).filter((c) => c.activa && (c.sucursal_id === null || c.sucursal_id === s.sucursal_id))

  return (
    <Tarjeta className="overflow-hidden text-sm">
      <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
        <h3 className="font-semibold">
          Saldo a favor: <span className="tabular-nums">{formatoCOP(s.saldo_favor)}</span>
        </h3>
        {gestiona && s.saldo_favor > 0 && !devolviendo && (
          <Boton variante="texto" className="print:hidden" onClick={() => setDevolviendo(true)}>
            Registrar devolución
          </Boton>
        )}
      </div>
      {devolviendo && (
        <form
          className="flex flex-col gap-3 border-b border-zinc-100 bg-zinc-50 px-4 py-3 print:hidden"
          onSubmit={(e) => {
            e.preventDefault()
            devolver.mutate(
              {
                sucursal_id: s.sucursal_id,
                cliente_id: clienteId,
                monto: Number(monto),
                medio,
                cuenta_bancaria_id: medio === 'transferencia' ? Number(cuenta) || null : null,
                motivo,
              },
              { onSuccess: () => setDevolviendo(false) },
            )
          }}
        >
          <div className="grid gap-3 sm:grid-cols-[10rem_10rem_1fr]">
            <Campo
              etiqueta="Monto"
              inputMode="numeric"
              value={monto === '' ? '' : formatoMiles(Number(monto))}
              onChange={(e) => setMonto(e.target.value.replace(/\D/g, '').slice(0, 12))}
            />
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium text-zinc-800">Medio</span>
              <select
                value={medio}
                onChange={(e) => setMedio(e.target.value as 'efectivo' | 'transferencia')}
                className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm"
              >
                <option value="efectivo">Efectivo</option>
                <option value="transferencia">Transferencia</option>
              </select>
            </label>
            <Campo etiqueta="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} />
          </div>
          {medio === 'transferencia' && (
            <label className="flex flex-col gap-1 sm:w-80">
              <span className="text-sm font-medium text-zinc-800">Cuenta de donde sale</span>
              <select value={cuenta} onChange={(e) => setCuenta(e.target.value)} className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm">
                <option value="">Elige la cuenta</option>
                {cuentas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.banco} {c.numero.slice(-4).padStart(8, '*')}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p className="text-xs text-zinc-500">El dinero sale de la caja (efectivo, con la caja abierta) o de la cuenta.</p>
          {devolver.isError && <Alerta tipo="error">{devolver.error.message}</Alerta>}
          <div className="flex gap-2">
            <Boton type="submit" cargando={devolver.isPending}>
              Registrar devolución
            </Boton>
            <Boton type="button" variante="secundario" onClick={() => setDevolviendo(false)}>
              Cancelar
            </Boton>
          </div>
        </form>
      )}
      <ul className="divide-y divide-zinc-100">
        {s.movimientos_saldo_favor.map((m) => (
          <li key={m.id} className="flex items-baseline justify-between gap-3 px-4 py-2">
            <span>
              {textoMovimientoFavor[m.tipo] ?? m.tipo}
              {m.nota && <span className="text-zinc-500"> · {m.nota}</span>}
              <span className="block text-xs text-zinc-500">{formatoFechaHora(m.creado_en)}</span>
            </span>
            <span className={`tabular-nums ${m.monto > 0 ? 'text-green-800' : ''}`}>
              {m.monto > 0 ? '+' : '−'}
              {formatoCOP(Math.abs(m.monto))}
            </span>
          </li>
        ))}
      </ul>
    </Tarjeta>
  )
}
