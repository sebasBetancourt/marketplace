import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { useCrearRecibo, useCuentasBancarias, type CuentaEstado, type EstadoCuentaSucursal } from '@/features/cartera/api'
import { hoyColombia, nombreCuenta } from '@/features/cartera/textos'
import { CampoSucursal } from '@/features/sucursales/CampoSucursal'
import { sucursalPorDefecto, useSucursalActual } from '@/features/sucursales/contexto'
import { esErrorApi } from '@/lib/api/errores'
import { formatoCOP, formatoMiles } from '@/lib/formato'

// Orden en que la API reparte un pago (D7): primero la que vence antes, las
// por entregar al final. Aquí solo se muestra la sugerencia; la API decide.
function ordenar(cuentas: CuentaEstado[]) {
  return [...cuentas].sort((a, b) => {
    if (a.vence_en !== b.vence_en) {
      if (a.vence_en === null) return 1
      if (b.vence_en === null) return -1
      return a.vence_en < b.vence_en ? -1 : 1
    }
    return a.fecha === b.fecha ? a.id - b.id : a.fecha < b.fecha ? -1 : 1
  })
}

export function RegistrarPago({
  clienteId,
  sucursal,
  alCancelar,
}: {
  clienteId: number
  sucursal: EstadoCuentaSucursal | null
  alCancelar: () => void
}) {
  const navigate = useNavigate()
  const crear = useCrearRecibo()
  const bancarias = useCuentasBancarias()
  const contexto = useSucursalActual()
  const [sucursalId, setSucursalId] = useState<number | undefined>(sucursal?.sucursal_id)
  const elegida = sucursal?.sucursal_id ?? sucursalId ?? sucursalPorDefecto(contexto)

  const abiertas = ordenar((sucursal?.cuentas ?? []).filter((c) => c.saldo > 0 && c.estado !== 'anulada'))
  const [valor, setValor] = useState('')
  const [fecha, setFecha] = useState(hoyColombia())
  const [medio, setMedio] = useState<'efectivo' | 'transferencia'>('efectivo')
  const [cuentaBancaria, setCuentaBancaria] = useState<number | null>(null)
  const [referencia, setReferencia] = useState('')
  const [notas, setNotas] = useState('')
  const [manual, setManual] = useState(false)
  const [montos, setMontos] = useState<Record<number, string>>({})
  const [errores, setErrores] = useState<Record<string, string>>({})

  const v = Number(valor) || 0
  // Sugerencia automática: lo que alcance, en orden.
  const sugerido: Record<number, number> = {}
  let resto = v
  for (const c of abiertas) {
    const m = Math.min(resto, c.saldo)
    if (m > 0) sugerido[c.id] = m
    resto -= m
  }
  const aplicado = manual
    ? abiertas.reduce((a, c) => a + (Number(montos[c.id]) || 0), 0)
    : abiertas.reduce((a, c) => a + (sugerido[c.id] ?? 0), 0)
  const aFavor = v - aplicado

  const cuentasUsables = (bancarias.data?.items ?? []).filter(
    (c) => c.activa && (c.sucursal_id === null || c.sucursal_id === elegida),
  )

  function enviar(e: FormEvent) {
    e.preventDefault()
    setErrores({})
    if (v <= 0) return setErrores({ valor: 'Escribe el valor del pago' })
    if (manual && aplicado > v) return setErrores({ aplicaciones: 'Lo aplicado supera el valor del pago' })
    crear.mutate(
      {
        sucursal_id: elegida ?? null,
        cliente_id: clienteId,
        fecha,
        valor: v,
        medio,
        cuenta_bancaria_id: medio === 'transferencia' ? cuentaBancaria : null,
        referencia,
        notas,
        aplicaciones: manual
          ? abiertas
              .filter((c) => Number(montos[c.id]) > 0)
              .map((c) => ({ cuenta_id: c.id, monto: Number(montos[c.id]) }))
          : null,
      },
      {
        onSuccess: (r) => navigate(`/cartera/recibos/${r.id}`, { state: { creado: true } }),
        onError: (err) => setErrores(esErrorApi(err) && err.campo ? { [err.campo]: err.message } : { general: err.message }),
      },
    )
  }

  return (
    <form onSubmit={enviar} noValidate className="mt-3 flex flex-col gap-4 rounded-lg bg-zinc-50 p-4 text-left print:hidden">
      <h4 className="text-sm font-semibold">Registrar pago</h4>
      {!sucursal && (
        <CampoSucursal valor={elegida} onCambiar={setSucursalId} ayuda="El pago queda en la cartera de esta sucursal." />
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <Campo
          etiqueta="Valor"
          inputMode="numeric"
          value={valor === '' ? '' : formatoMiles(Number(valor))}
          onChange={(e) => setValor(e.target.value.replace(/\D/g, '').slice(0, 13))}
          error={errores.valor}
          autoFocus
        />
        <Campo
          etiqueta="Fecha del pago"
          type="date"
          value={fecha}
          max={hoyColombia()}
          onChange={(e) => setFecha(e.target.value)}
          error={errores.fecha}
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
      </div>
      {medio === 'transferencia' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-zinc-800">Cuenta a la que entró</span>
            <select
              value={cuentaBancaria ?? ''}
              onChange={(e) => setCuentaBancaria(e.target.value ? Number(e.target.value) : null)}
              aria-invalid={errores.cuenta_bancaria_id ? true : undefined}
              className={`rounded-md border bg-white px-3 py-2 text-sm ${errores.cuenta_bancaria_id ? 'border-red-500' : 'border-zinc-300'}`}
            >
              <option value="">Elige la cuenta</option>
              {cuentasUsables.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.banco} {c.tipo} {c.numero}
                </option>
              ))}
            </select>
            {errores.cuenta_bancaria_id ? (
              <span className="text-xs text-red-600">{errores.cuenta_bancaria_id}</span>
            ) : cuentasUsables.length === 0 ? (
              <span className="text-xs text-zinc-500">No hay cuentas bancarias. El dueño las agrega en Cartera → Cuentas bancarias.</span>
            ) : null}
          </label>
          <Campo
            etiqueta="Referencia (opcional)"
            value={referencia}
            onChange={(e) => setReferencia(e.target.value)}
            maxLength={100}
            error={errores.referencia}
          />
        </div>
      )}

      {abiertas.length > 0 ? (
        <fieldset className="flex flex-col gap-2 text-sm">
          <legend className="mb-1 font-medium text-zinc-800">A qué cuentas se aplica</legend>
          <div className="flex gap-4">
            <label className="flex items-center gap-1.5">
              <input type="radio" checked={!manual} onChange={() => setManual(false)} className="size-4 accent-tinta" />
              Primero la que vence antes
            </label>
            <label className="flex items-center gap-1.5">
              <input type="radio" checked={manual} onChange={() => setManual(true)} className="size-4 accent-tinta" />
              Elegir
            </label>
          </div>
          <ul className="divide-y divide-zinc-200 rounded-md border border-zinc-200 bg-white">
            {abiertas.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <span>
                  {nombreCuenta(c)}
                  <span className="block text-xs text-zinc-500">Saldo {formatoCOP(c.saldo)}</span>
                </span>
                {manual ? (
                  <input
                    inputMode="numeric"
                    aria-label={`Abono a ${nombreCuenta(c)}`}
                    value={montos[c.id] ? formatoMiles(Number(montos[c.id])) : ''}
                    onChange={(e) => setMontos((m) => ({ ...m, [c.id]: e.target.value.replace(/\D/g, '').slice(0, 13) }))}
                    className="w-32 rounded-md border border-zinc-300 px-2 py-1 text-right tabular-nums"
                  />
                ) : (
                  <span className="tabular-nums">{sugerido[c.id] ? formatoCOP(sugerido[c.id]) : '—'}</span>
                )}
              </li>
            ))}
          </ul>
          {errores.aplicaciones && <p className="text-xs text-red-600">{errores.aplicaciones}</p>}
        </fieldset>
      ) : (
        <p className="text-sm text-zinc-600">No tiene cuentas abiertas: el pago queda como anticipo (saldo a favor).</p>
      )}
      {v > 0 && aFavor > 0 && abiertas.length > 0 && (
        <p className="text-sm text-green-800">Quedan {formatoCOP(aFavor)} como saldo a favor.</p>
      )}
      <Campo etiqueta="Notas (opcional)" value={notas} onChange={(e) => setNotas(e.target.value)} maxLength={500} />
      {errores.general && <Alerta tipo="error">{errores.general}</Alerta>}
      {/* El efectivo entra a la caja: sin caja abierta no se registra (fase 5). */}
      {errores.caja && (
        <Alerta tipo="error">
          {errores.caja}. <Link to="/caja" className="font-medium underline">Ir a Caja</Link>
        </Alerta>
      )}
      <div className="flex gap-2">
        <Boton type="submit" cargando={crear.isPending}>
          Registrar pago
        </Boton>
        <Boton type="button" variante="secundario" onClick={alCancelar}>
          Cancelar
        </Boton>
      </div>
    </form>
  )
}
