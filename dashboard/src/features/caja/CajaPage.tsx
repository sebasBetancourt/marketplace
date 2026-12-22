import { useState } from 'react'
import { ArrowLeftRight, Banknote, List, Lock, Plus, ReceiptText, Wallet } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { Insignia } from '@/components/ui/Insignia'
import { Selector } from '@/components/ui/Selector'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta, puede } from '@/features/auth/permisos'
import { AbrirCaja } from '@/features/caja/AbrirCaja'
import {
  useCerrarCaja,
  useCrearIngreso,
  useResumenCaja,
  useSaldoInicial,
  useSucursalCaja,
  useTraslado,
  useTurnos,
  type ResumenCaja,
  type TurnoCaja,
} from '@/features/caja/api'
import { conSigno, soloPesos, textoOrigen } from '@/features/caja/textos'
import { formatoDia } from '@/features/cartera/textos'
import { formatoFechaHora } from '@/lib/fecha'
import { formatoCOP, formatoMiles } from '@/lib/formato'

const claseBoton =
  'inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm font-medium text-zinc-800 shadow-xs hover:bg-zinc-50'

// Caja de la sucursal (docs/plan-fase5-mostrador-caja.md): el turno de hoy, lo
// que entró y salió, el cierre y los saldos de las cuentas.
export function CajaPage() {
  const usuario = useUsuario()
  const caja = useResumenCaja()
  const { nombre, varias } = useSucursalCaja()
  const opera = gestionaEnCuenta(usuario, 'mostrador:vender') || gestionaEnCuenta(usuario, 'caja:gestionar')
  const verTodo = puede(usuario, 'caja:ver')
  const d = caja.data
  const turno = d?.turno

  const acciones = verTodo && (
    <>
      <Link to="/caja/movimientos" className={claseBoton}>
        <List className="size-4" aria-hidden="true" /> Movimientos
      </Link>
      <Link to="/caja/egresos" className={claseBoton}>
        <ReceiptText className="size-4" aria-hidden="true" /> Egresos
      </Link>
    </>
  )
  const titulo = varias ? `Caja · ${nombre}` : 'Caja'

  if (caja.isError) return <Alerta tipo="error">No pudimos cargar la caja. {caja.error.message}</Alerta>
  if (!d) return <div className="h-64 animate-pulse rounded-xl bg-white" aria-label="Cargando caja" />

  return (
    <>
      <PageHeader titulo={titulo} icono={Wallet} acciones={acciones} />
      <div className="flex flex-col gap-4">
        {turno?.abierto ? (
          <TurnoAbierto turno={turno} opera={opera} gestiona={gestionaEnCuenta(usuario, 'caja:gestionar')} resumen={d} />
        ) : (
          <>
            <AbrirCaja
              sugerida={d.base_sugerida}
              puede={opera}
              mensaje="Abre la caja al empezar el día: el efectivo de las ventas, los recibos y los cobros entra al turno, y al cerrar lo cuentas."
            />
            {turno && (
              <p className="text-center text-sm text-zinc-600">
                Último cierre: {formatoFechaHora(turno.cerrado_en ?? turno.abierto_en)}
                {turno.diferencia !== null && turno.diferencia !== 0 && ` · ${turno.diferencia > 0 ? 'sobraron' : 'faltaron'} ${formatoCOP(Math.abs(turno.diferencia))}`}
                {' · '}
                <Link to={`/caja/turnos/${turno.id}`} className="font-medium underline">
                  Ver cierre
                </Link>
              </p>
            )}
          </>
        )}
        {verTodo && <Cuentas resumen={d} gestiona={gestionaEnCuenta(usuario, 'caja:gestionar')} />}
        {verTodo && <Turnos />}
      </div>
    </>
  )
}

// Entradas y salidas del turno, en efectivo y por transferencia.
export function TotalesTurno({ turno }: { turno: TurnoCaja }) {
  const efectivo = turno.totales.filter((t) => t.medio === 'efectivo')
  const transferencia = turno.totales.filter((t) => t.medio === 'transferencia')
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <h3 className="mb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">Efectivo</h3>
        <dl className="flex flex-col gap-0.5 text-sm">
          <Fila texto="Base" valor={formatoCOP(turno.base)} />
          {efectivo.map((t) => (
            <Fila key={t.origen} texto={`${textoOrigen[t.origen]} (${t.cantidad})`} valor={conSigno(t.valor, formatoCOP)} />
          ))}
          <Fila texto={turno.abierto ? 'Debe haber' : 'Debía haber'} valor={formatoCOP(turno.esperado)} fuerte />
        </dl>
      </div>
      <div>
        <h3 className="mb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">Transferencias</h3>
        {transferencia.length === 0 ? (
          <p className="text-sm text-zinc-500">Ninguna en este turno.</p>
        ) : (
          <dl className="flex flex-col gap-0.5 text-sm">
            {transferencia.map((t) => (
              <Fila key={t.origen} texto={`${textoOrigen[t.origen]} (${t.cantidad})`} valor={conSigno(t.valor, formatoCOP)} />
            ))}
          </dl>
        )}
      </div>
    </div>
  )
}

function Fila({ texto, valor, fuerte }: { texto: string; valor: string; fuerte?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${fuerte ? 'border-t border-zinc-200 pt-1 font-semibold' : ''}`}>
      <dt className={fuerte ? '' : 'text-zinc-600'}>{texto}</dt>
      <dd className="tabular-nums">{valor}</dd>
    </div>
  )
}

type Panel = null | 'cerrar' | 'ingreso' | 'traslado'

function TurnoAbierto({ turno, opera, gestiona, resumen }: { turno: TurnoCaja; opera: boolean; gestiona: boolean; resumen: ResumenCaja }) {
  const [panel, setPanel] = useState<Panel>(null)
  return (
    <>
      <Tarjeta className="p-4">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm text-zinc-600">
              Abierta por {turno.abierto_por} · {formatoFechaHora(turno.abierto_en)}
            </p>
            <p className="mt-1 text-sm text-zinc-600">Efectivo que debe haber</p>
            <p className="text-3xl font-semibold tabular-nums">{formatoCOP(turno.esperado)}</p>
          </div>
          {opera && (
            <div className="flex flex-wrap gap-2">
              <Link to="/caja/egresos/nuevo" className={claseBoton}>
                <Plus className="size-4" aria-hidden="true" /> Registrar egreso
              </Link>
              {gestiona && (
                <>
                  <button className={claseBoton} onClick={() => setPanel('ingreso')}>
                    <Banknote className="size-4" aria-hidden="true" /> Otro ingreso
                  </button>
                  <button className={claseBoton} onClick={() => setPanel('traslado')}>
                    <ArrowLeftRight className="size-4" aria-hidden="true" /> Consignar o retirar
                  </button>
                </>
              )}
              <Boton onClick={() => setPanel('cerrar')}>
                <Lock className="mr-1.5 size-4" aria-hidden="true" /> Cerrar caja
              </Boton>
            </div>
          )}
        </div>
        <TotalesTurno turno={turno} />
      </Tarjeta>
      {panel === 'cerrar' && <Cerrar turno={turno} onCancelar={() => setPanel(null)} />}
      {panel === 'ingreso' && <Ingreso onListo={() => setPanel(null)} />}
      {panel === 'traslado' && <Traslado onListo={() => setPanel(null)} resumen={resumen} efectivo={turno.esperado} />}
    </>
  )
}

function CampoPesos({ etiqueta, valor, onCambiar, ayuda }: { etiqueta: string; valor: number | null; onCambiar: (v: number | null) => void; ayuda?: string }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium text-zinc-800">{etiqueta}</span>
      <span className="flex items-center rounded-md border border-zinc-300 bg-white px-2 focus-within:border-marca-texto focus-within:ring-2 focus-within:ring-marca/50">
        <span className="text-zinc-500">$</span>
        <input
          inputMode="numeric"
          value={valor === null ? '' : formatoMiles(valor)}
          onChange={(e) => onCambiar(soloPesos(e.target.value))}
          aria-label={etiqueta}
          className="w-full bg-transparent py-2 pl-1 tabular-nums outline-none"
        />
      </span>
      {ayuda && <span className="text-xs text-zinc-500">{ayuda}</span>}
    </label>
  )
}

// Cierre (D9): contar el efectivo; si no cuadra, la nota es obligatoria.
function Cerrar({ turno, onCancelar }: { turno: TurnoCaja; onCancelar: () => void }) {
  const cerrar = useCerrarCaja(turno.id)
  const navigate = useNavigate()
  const [contado, setContado] = useState<number | null>(null)
  const [nota, setNota] = useState('')
  const diferencia = contado === null ? null : contado - turno.esperado
  return (
    <Tarjeta className="flex max-w-md flex-col gap-3 p-4 text-sm">
      <h2 className="font-semibold">Cerrar caja</h2>
      <CampoPesos etiqueta="Efectivo contado" valor={contado} onCambiar={setContado} ayuda={`Debe haber ${formatoCOP(turno.esperado)}.`} />
      {diferencia !== null && (
        <p className={`font-medium ${diferencia === 0 ? 'text-green-800' : 'text-red-700'}`}>
          {diferencia === 0 ? 'Cuadra.' : diferencia > 0 ? `Sobran ${formatoCOP(diferencia)}.` : `Faltan ${formatoCOP(-diferencia)}.`}
        </p>
      )}
      {diferencia !== null && diferencia !== 0 && (
        <Campo etiqueta="¿Qué pasó?" value={nota} onChange={(e) => setNota(e.target.value)} maxLength={500} />
      )}
      {cerrar.isError && <Alerta tipo="error">{cerrar.error.message}</Alerta>}
      <div className="flex gap-2">
        <Boton
          disabled={contado === null}
          cargando={cerrar.isPending}
          onClick={() => cerrar.mutate({ contado: contado ?? 0, nota: nota || undefined }, { onSuccess: (t) => navigate(`/caja/turnos/${t.id}`) })}
        >
          Cerrar caja
        </Boton>
        <Boton variante="secundario" onClick={onCancelar}>
          Cancelar
        </Boton>
      </div>
    </Tarjeta>
  )
}

function Ingreso({ onListo }: { onListo: () => void }) {
  const crear = useCrearIngreso()
  const [valor, setValor] = useState<number | null>(null)
  const [concepto, setConcepto] = useState('')
  const [cuenta, setCuenta] = useState('')
  return (
    <Tarjeta className="flex max-w-md flex-col gap-3 p-4 text-sm">
      <h2 className="font-semibold">Otro ingreso</h2>
      <p className="text-zinc-600">Dinero que no es una venta ni un pago de un cliente: un reintegro, un aporte de un socio…</p>
      <CampoPesos etiqueta="Valor" valor={valor} onCambiar={setValor} />
      <Campo etiqueta="Concepto" value={concepto} onChange={(e) => setConcepto(e.target.value)} maxLength={200} />
      <CuentaOEfectivo valor={cuenta} onCambiar={setCuenta} etiqueta="Entra a" />
      {crear.isError && <Alerta tipo="error">{crear.error.message}</Alerta>}
      <div className="flex gap-2">
        <Boton
          cargando={crear.isPending}
          onClick={() =>
            crear.mutate(
              { valor: valor ?? 0, concepto, medio: cuenta ? 'transferencia' : 'efectivo', cuenta_bancaria_id: Number(cuenta) || null },
              { onSuccess: onListo },
            )
          }
        >
          Registrar ingreso
        </Boton>
        <Boton variante="secundario" onClick={onListo}>
          Cancelar
        </Boton>
      </div>
    </Tarjeta>
  )
}

// "" = la caja (efectivo); si no, el id de la cuenta.
function CuentaOEfectivo({ valor, onCambiar, etiqueta }: { valor: string; onCambiar: (v: string) => void; etiqueta: string }) {
  const caja = useResumenCaja()
  const cuentas = (caja.data?.cuentas ?? []).filter((c) => c.activa)
  return (
    <Selector etiqueta={etiqueta} value={valor} onChange={(e) => onCambiar(e.target.value)}>
      <option value="">La caja (efectivo)</option>
      {cuentas.map((c) => (
        <option key={c.id} value={c.id}>
          {c.banco} {c.numero}
        </option>
      ))}
    </Selector>
  )
}

// Consignar el efectivo en el banco o retirarlo (D17).
function Traslado({ onListo, resumen, efectivo }: { onListo: () => void; resumen: ResumenCaja; efectivo: number }) {
  const traslado = useTraslado()
  const cuentas = resumen.cuentas.filter((c) => c.activa)
  const [sentido, setSentido] = useState<'consignacion' | 'retiro'>('consignacion')
  const [cuenta, setCuenta] = useState('')
  const [valor, setValor] = useState<number | null>(null)
  return (
    <Tarjeta className="flex max-w-md flex-col gap-3 p-4 text-sm">
      <h2 className="font-semibold">Consignar o retirar</h2>
      <Selector etiqueta="Movimiento" value={sentido} onChange={(e) => setSentido(e.target.value as 'consignacion' | 'retiro')}>
        <option value="consignacion">Consignar el efectivo en el banco</option>
        <option value="retiro">Retirar del banco a la caja</option>
      </Selector>
      <Selector etiqueta="Cuenta" value={cuenta} onChange={(e) => setCuenta(e.target.value)}>
        <option value="">Elige la cuenta</option>
        {cuentas.map((c) => (
          <option key={c.id} value={c.id}>
            {c.banco} {c.numero}
          </option>
        ))}
      </Selector>
      <CampoPesos etiqueta="Valor" valor={valor} onCambiar={setValor} ayuda={sentido === 'consignacion' ? `En la caja hay ${formatoCOP(efectivo)}.` : undefined} />
      {traslado.isError && <Alerta tipo="error">{traslado.error.message}</Alerta>}
      <div className="flex gap-2">
        <Boton
          disabled={!cuenta}
          cargando={traslado.isPending}
          onClick={() => traslado.mutate({ cuenta_bancaria_id: Number(cuenta), sentido, valor: valor ?? 0 }, { onSuccess: onListo })}
        >
          Registrar
        </Boton>
        <Boton variante="secundario" onClick={onListo}>
          Cancelar
        </Boton>
      </div>
    </Tarjeta>
  )
}

function Cuentas({ resumen, gestiona }: { resumen: ResumenCaja; gestiona: boolean }) {
  if (resumen.cuentas.length === 0) return null
  return (
    <Tarjeta className="overflow-hidden">
      <h2 className="border-b border-zinc-200 px-4 py-3 text-sm font-semibold">Cuentas bancarias</h2>
      <ul className="divide-y divide-zinc-100">
        {resumen.cuentas.map((c) => (
          <li key={c.id} className="flex flex-col gap-2 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-medium">
                {c.banco} {c.numero} {!c.activa && <Insignia>Inactiva</Insignia>}
              </p>
              <p className="text-xs text-zinc-500">
                {c.compartida ? 'De toda la cuenta' : 'De esta sucursal'}
                {c.saldo_inicial_desde ? ` · desde el ${formatoDia(c.saldo_inicial_desde)}` : ' · sin saldo inicial: solo lo movido desde la caja'}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-base font-semibold tabular-nums">{formatoCOP(c.saldo)}</span>
              {gestiona && !c.saldo_inicial_desde && <SaldoInicial cuenta={c.id} />}
            </div>
          </li>
        ))}
      </ul>
    </Tarjeta>
  )
}

function SaldoInicial({ cuenta }: { cuenta: number }) {
  const guardar = useSaldoInicial(cuenta)
  const [abierto, setAbierto] = useState(false)
  const [fecha, setFecha] = useState(() => new Date().toISOString().slice(0, 10))
  const [valor, setValor] = useState<number | null>(null)
  if (!abierto) {
    return (
      <button onClick={() => setAbierto(true)} className="text-xs font-medium text-zinc-700 underline">
        Poner saldo inicial
      </button>
    )
  }
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Campo etiqueta="Fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
      <CampoPesos etiqueta="Saldo ese día" valor={valor} onCambiar={setValor} />
      <Boton cargando={guardar.isPending} onClick={() => guardar.mutate({ fecha, valor: valor ?? 0 }, { onSuccess: () => setAbierto(false) })}>
        Guardar
      </Boton>
      {guardar.isError && <p className="w-full text-xs text-red-700">{guardar.error.message}</p>}
    </div>
  )
}

function Turnos() {
  const turnos = useTurnos()
  const cerrados = (turnos.data?.items ?? []).filter((t) => t.cerrado_en)
  if (cerrados.length === 0) return null
  return (
    <Tarjeta className="overflow-hidden">
      <h2 className="border-b border-zinc-200 px-4 py-3 text-sm font-semibold">Cierres anteriores</h2>
      <ul className="divide-y divide-zinc-100">
        {cerrados.slice(0, 10).map((t) => (
          <li key={t.id}>
            <Link to={`/caja/turnos/${t.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-zinc-50">
              <span>
                {formatoFechaHora(t.cerrado_en ?? t.abierto_en)}
                <span className="block text-xs text-zinc-500">Cerró {t.cerrado_por}</span>
              </span>
              <span className="text-right tabular-nums">
                {formatoCOP(t.contado ?? 0)}
                {t.diferencia !== null && t.diferencia !== 0 && (
                  <span className={`block text-xs ${t.diferencia < 0 ? 'text-red-700' : 'text-zinc-600'}`}>
                    {t.diferencia < 0 ? `Faltaron ${formatoCOP(-t.diferencia)}` : `Sobraron ${formatoCOP(t.diferencia)}`}
                  </span>
                )}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Tarjeta>
  )
}
