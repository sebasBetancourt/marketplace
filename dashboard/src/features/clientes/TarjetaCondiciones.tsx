import { useState, type FormEvent } from 'react'
import { Ban, Handshake } from 'lucide-react'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { Insignia } from '@/components/ui/Insignia'
import {
  useBloqueoCliente,
  useEditarCondiciones,
  type CondicionesCliente,
  type FormaPago,
} from '@/features/clientes/api'
import { resumenCondicion } from '@/features/clientes/documento'
import { useSucursalActual } from '@/features/sucursales/contexto'
import { esErrorApi } from '@/lib/api/errores'
import { formatoFechaHora } from '@/lib/fecha'
import { VendedorDelCliente } from '@/features/vendedores/Vendedor'
import { formatoCOP, formatoMiles } from '@/lib/formato'
import { TasaMoraDelCliente } from '@/features/mora/TasaMoraDelCliente'

// Condiciones comerciales y bloqueo, una tarjeta por sucursal donde es cliente
// (la del selector, o todas las visibles). Las define la cuenta; el superadmin
// solo las ve.
export function CondicionesPorSucursal({
  clienteId,
  condiciones,
  puedeEditar,
  conCuenta,
}: {
  clienteId: number
  condiciones: CondicionesCliente[]
  puedeEditar: boolean
  // Superadmin: muestra a qué cuenta pertenece cada sucursal.
  conCuenta: boolean
}) {
  const { actual } = useSucursalActual()
  const visibles = actual ? condiciones.filter((c) => c.sucursal_id === actual.id) : condiciones
  if (visibles.length === 0) return null
  return (
    <>
      {visibles.map((c) => (
        <TarjetaSucursal key={c.sucursal_id} clienteId={clienteId} condicion={c} puedeEditar={puedeEditar} conCuenta={conCuenta} />
      ))}
    </>
  )
}

function TarjetaSucursal({
  clienteId,
  condicion: c,
  puedeEditar,
  conCuenta,
}: {
  clienteId: number
  condicion: CondicionesCliente
  puedeEditar: boolean
  conCuenta: boolean
}) {
  const [editando, setEditando] = useState<'condiciones' | 'bloqueo' | null>(null)
  return (
    <Tarjeta className="overflow-hidden text-sm">
      <div className="flex items-start justify-between gap-2 border-b border-zinc-200 px-4 py-3">
        <h2 className="flex items-center gap-1.5 font-semibold">
          <Handshake className="size-4 shrink-0" aria-hidden="true" />
          <span>
            Condiciones con {c.sucursal}
            {conCuenta && <span className="block text-xs font-normal text-zinc-500">{c.proveedor}</span>}
          </span>
        </h2>
        {c.bloqueado && <Insignia tono="rojo">Bloqueado</Insignia>}
      </div>

      {editando === 'condiciones' ? (
        <FormularioCondiciones clienteId={clienteId} condicion={c} alTerminar={() => setEditando(null)} />
      ) : (
        <div className="px-4 py-3">
          <dl className="grid grid-cols-2 gap-2">
            <div>
              <dt className="text-xs text-zinc-500">Forma de pago</dt>
              <dd>{resumenCondicion(c)}</dd>
            </div>
            {c.forma_pago === 'credito' && (
              <div>
                <dt className="text-xs text-zinc-500">Cupo</dt>
                <dd className="tabular-nums">{c.cupo === null ? 'Sin cupo' : formatoCOP(c.cupo)}</dd>
              </div>
            )}
          </dl>
          {puedeEditar && editando === null && (
            <Boton variante="texto" className="mt-2 -ml-3.5" onClick={() => setEditando('condiciones')}>
              Cambiar condiciones
            </Boton>
          )}
        </div>
      )}

      {!conCuenta && <VendedorDelCliente clienteId={clienteId} sucursalId={c.sucursal_id} vendedorId={c.vendedor_id} vendedor={c.vendedor} />}
      {!conCuenta && c.forma_pago === 'credito' && <TasaMoraDelCliente clienteId={clienteId} sucursalId={c.sucursal_id} />}

      <div className="border-t border-zinc-100 px-4 py-3">
        {editando === 'bloqueo' ? (
          <FormularioBloqueo clienteId={clienteId} condicion={c} alTerminar={() => setEditando(null)} />
        ) : c.bloqueado ? (
          <div className="flex flex-col gap-2">
            <p className="flex items-center gap-1.5 font-medium text-red-800">
              <Ban className="size-4" aria-hidden="true" /> No puede enviarle pedidos nuevos
            </p>
            <p>
              <span className="text-zinc-500">Motivo:</span> {c.motivo_bloqueo}
            </p>
            {c.bloqueado_en && (
              <p className="text-xs text-zinc-500">
                {c.bloqueado_por ? `${c.bloqueado_por}, ` : ''}
                {formatoFechaHora(c.bloqueado_en)}
              </p>
            )}
            {puedeEditar && editando === null && <Desbloquear clienteId={clienteId} sucursalId={c.sucursal_id} />}
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            <p className="text-zinc-600">Puede enviarle pedidos.</p>
            {puedeEditar && editando === null && (
              <Boton variante="texto" className="-ml-3.5 w-fit" onClick={() => setEditando('bloqueo')}>
                Bloquear pedidos nuevos
              </Boton>
            )}
          </div>
        )}
      </div>
    </Tarjeta>
  )
}

const atajosPlazo = [15, 30, 90]

function FormularioCondiciones({
  clienteId,
  condicion: c,
  alTerminar,
}: {
  clienteId: number
  condicion: CondicionesCliente
  alTerminar: () => void
}) {
  const editar = useEditarCondiciones(clienteId)
  const [forma, setForma] = useState<FormaPago>(c.forma_pago)
  const [plazo, setPlazo] = useState(String(c.plazo_dias ?? c.plazo_credito_defecto))
  const [sinCupo, setSinCupo] = useState(c.cupo === null)
  const [cupo, setCupo] = useState(c.cupo === null ? '' : String(c.cupo))
  const [errores, setErrores] = useState<{ plazo_dias?: string; cupo?: string; general?: string }>({})

  function enviar(e: FormEvent) {
    e.preventDefault()
    setErrores({})
    if (forma === 'credito' && !sinCupo && !Number(cupo)) return setErrores({ cupo: 'Escribe el cupo o marca "Sin cupo"' })
    editar.mutate(
      {
        sucursal_id: c.sucursal_id,
        forma_pago: forma,
        plazo_dias: forma === 'credito' ? Number(plazo) || null : null,
        cupo: forma === 'credito' && !sinCupo ? Number(cupo) : null,
      },
      {
        onSuccess: alTerminar,
        onError: (err) =>
          setErrores(esErrorApi(err) && err.campo ? { [err.campo]: err.message } : { general: err.message }),
      },
    )
  }

  return (
    <form onSubmit={enviar} noValidate className="flex flex-col gap-3 bg-zinc-50 px-4 py-3">
      <fieldset className="flex gap-4">
        <legend className="sr-only">Forma de pago</legend>
        {(['contado', 'credito'] as const).map((f) => (
          <label key={f} className="flex items-center gap-1.5">
            <input type="radio" checked={forma === f} onChange={() => setForma(f)} className="size-4 accent-tinta" />
            {f === 'contado' ? 'De contado' : 'A crédito'}
          </label>
        ))}
      </fieldset>
      {forma === 'credito' && (
        <>
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-end gap-2">
              <div className="w-28">
                <Campo
                  etiqueta="Plazo (días)"
                  inputMode="numeric"
                  value={plazo}
                  onChange={(e) => setPlazo(e.target.value.replace(/\D/g, '').slice(0, 3))}
                />
              </div>
              {atajosPlazo.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setPlazo(String(d))}
                  aria-pressed={plazo === String(d)}
                  className={`mb-0.5 rounded-md border px-2.5 py-1.5 ${
                    plazo === String(d) ? 'border-tinta bg-white font-semibold' : 'border-zinc-300 bg-white hover:bg-zinc-100'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
            {errores.plazo_dias && <p className="text-xs text-red-600">{errores.plazo_dias}</p>}
          </div>
          <div className="flex flex-col gap-2">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={sinCupo} onChange={(e) => setSinCupo(e.target.checked)} className="size-4 accent-tinta" />
              Sin cupo (sin límite)
            </label>
            {!sinCupo && (
              <div className="w-48">
                <Campo
                  etiqueta="Cupo"
                  inputMode="numeric"
                  value={cupo === '' ? '' : formatoMiles(Number(cupo))}
                  onChange={(e) => setCupo(e.target.value.replace(/\D/g, '').slice(0, 12))}
                  ayuda="Lo máximo que puede deber."
                  error={errores.cupo}
                />
              </div>
            )}
          </div>
        </>
      )}
      {errores.general && <Alerta tipo="error">{errores.general}</Alerta>}
      <div className="flex gap-2">
        <Boton type="submit" cargando={editar.isPending}>
          Guardar condiciones
        </Boton>
        <Boton type="button" variante="secundario" onClick={alTerminar}>
          Cancelar
        </Boton>
      </div>
    </form>
  )
}

function FormularioBloqueo({
  clienteId,
  condicion: c,
  alTerminar,
}: {
  clienteId: number
  condicion: CondicionesCliente
  alTerminar: () => void
}) {
  const bloquear = useBloqueoCliente(clienteId)
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState<string | null>(null)

  function enviar(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!motivo.trim()) return setError('Escribe el motivo del bloqueo')
    bloquear.mutate(
      { sucursal_id: c.sucursal_id, bloqueado: true, motivo },
      { onSuccess: alTerminar, onError: (err) => setError(err.message) },
    )
  }

  return (
    <form onSubmit={enviar} noValidate className="flex flex-col gap-3">
      <p className="text-zinc-600">
        La ferretería no podrá enviarle pedidos nuevos a {c.sucursal}. Puede seguir viendo precios y armando su carrito, y sus
        pedidos abiertos siguen su curso.
      </p>
      <Campo
        etiqueta="Motivo"
        value={motivo}
        onChange={(e) => setMotivo(e.target.value)}
        maxLength={300}
        placeholder="Ej.: Factura 123 vencida"
        ayuda="La ferretería verá este motivo, junto con tu WhatsApp para comunicarse."
        error={error ?? undefined}
      />
      <div className="flex gap-2">
        <Boton type="submit" cargando={bloquear.isPending} className="!bg-red-700 hover:!bg-red-800">
          Bloquear pedidos
        </Boton>
        <Boton type="button" variante="secundario" onClick={alTerminar}>
          Cancelar
        </Boton>
      </div>
    </form>
  )
}

function Desbloquear({ clienteId, sucursalId }: { clienteId: number; sucursalId: number }) {
  const desbloquear = useBloqueoCliente(clienteId)
  return (
    <div>
      <Boton
        variante="secundario"
        cargando={desbloquear.isPending}
        onClick={() => desbloquear.mutate({ sucursal_id: sucursalId, bloqueado: false })}
      >
        Desbloquear
      </Boton>
      {desbloquear.isError && (
        <div className="mt-2">
          <Alerta tipo="error">No pudimos desbloquear. {desbloquear.error.message}</Alerta>
        </div>
      )}
    </div>
  )
}
