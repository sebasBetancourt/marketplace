import { useState, type FormEvent } from 'react'
import { ArrowLeft, Landmark } from 'lucide-react'
import { Link } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { Insignia } from '@/components/ui/Insignia'
import { useUsuario } from '@/features/auth/contexto'
import { puede } from '@/features/auth/permisos'
import { useCuentasBancarias, useGuardarCuentaBancaria, type CuentaBancaria } from '@/features/cartera/api'
import { useSucursalActual } from '@/features/sucursales/contexto'
import { esErrorApi } from '@/lib/api/errores'

// Cuentas bancarias de la distribuidora: cada transferencia dice a cuál entró.
// De toda la cuenta o de una sucursal. Las administra el dueño.
export function CuentasBancariasPage() {
  const usuario = useUsuario()
  const consulta = useCuentasBancarias()
  const [editando, setEditando] = useState<CuentaBancaria | 'nueva' | null>(null)
  const administra = puede(usuario, 'sucursales:administrar')
  const cuentas = consulta.data?.items ?? []

  const volver = (
    <Link to="/cartera" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
      <ArrowLeft className="size-4" aria-hidden="true" /> Cartera
    </Link>
  )
  const agregar = administra && editando === null && (
    <Boton onClick={() => setEditando('nueva')}>Agregar cuenta</Boton>
  )

  if (consulta.isError) return <Alerta tipo="error">No pudimos cargar las cuentas. {consulta.error.message}</Alerta>
  if (!consulta.data) return <div className="h-48 animate-pulse rounded-xl bg-white" aria-label="Cargando cuentas" />

  return (
    <>
      {volver}
      <PageHeader titulo="Cuentas bancarias" icono={Landmark} acciones={agregar} />
      {editando !== null && (
        <Formulario cuenta={editando === 'nueva' ? null : editando} alTerminar={() => setEditando(null)} />
      )}
      {cuentas.length === 0 && editando === null ? (
        <EstadoVacio
          icono={Landmark}
          titulo="Agrega las cuentas donde recibes transferencias"
          descripcion="Al registrar un pago por transferencia se elige a qué cuenta entró, para cuadrar el recaudo con el banco."
          accion={agregar || undefined}
        />
      ) : (
        cuentas.length > 0 && (
          <Tarjeta className="overflow-hidden">
            <ul className="divide-y divide-zinc-100 text-sm">
              {cuentas.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <p className="font-medium">
                      {c.banco} · {c.tipo === 'ahorros' ? 'Ahorros' : 'Corriente'} {c.numero}
                      {!c.activa && (
                        <span className="ml-2">
                          <Insignia tono="gris">Inactiva</Insignia>
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-zinc-500">
                      {c.titular} · {c.sucursal ?? 'Todas las sucursales'}
                    </p>
                  </div>
                  {administra && editando === null && (
                    <Boton variante="texto" onClick={() => setEditando(c)}>
                      Editar
                    </Boton>
                  )}
                </li>
              ))}
            </ul>
          </Tarjeta>
        )
      )}
    </>
  )
}

function Formulario({ cuenta, alTerminar }: { cuenta: CuentaBancaria | null; alTerminar: () => void }) {
  const guardar = useGuardarCuentaBancaria(cuenta?.id)
  const { sucursales } = useSucursalActual()
  const [v, setV] = useState({
    banco: cuenta?.banco ?? '',
    tipo: cuenta?.tipo ?? ('ahorros' as 'ahorros' | 'corriente'),
    numero: cuenta?.numero ?? '',
    titular: cuenta?.titular ?? '',
    sucursal_id: cuenta?.sucursal_id ?? null,
    activa: cuenta?.activa ?? true,
  })
  const [errores, setErrores] = useState<Record<string, string>>({})

  function enviar(e: FormEvent) {
    e.preventDefault()
    setErrores({})
    guardar.mutate(v, {
      onSuccess: alTerminar,
      onError: (err) => setErrores(esErrorApi(err) && err.campo ? { [err.campo]: err.message } : { general: err.message }),
    })
  }

  return (
    <Tarjeta className="mb-4 p-5">
      <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
        <h2 className="text-sm font-semibold">{cuenta ? 'Editar cuenta' : 'Nueva cuenta'}</h2>
        {errores.general && <Alerta tipo="error">{errores.general}</Alerta>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Banco" value={v.banco} onChange={(e) => setV({ ...v, banco: e.target.value })} maxLength={80} error={errores.banco} />
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-zinc-800">Tipo</span>
            <select
              value={v.tipo}
              onChange={(e) => setV({ ...v, tipo: e.target.value as 'ahorros' | 'corriente' })}
              className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm"
            >
              <option value="ahorros">Ahorros</option>
              <option value="corriente">Corriente</option>
            </select>
          </label>
          <Campo
            etiqueta="Número"
            inputMode="numeric"
            value={v.numero}
            onChange={(e) => setV({ ...v, numero: e.target.value })}
            maxLength={30}
            error={errores.numero}
          />
          <Campo etiqueta="Titular" value={v.titular} onChange={(e) => setV({ ...v, titular: e.target.value })} maxLength={120} error={errores.titular} />
          {sucursales.length > 1 && (
            <label className="flex flex-col gap-1">
              <span className="text-sm font-medium text-zinc-800">Sucursal</span>
              <select
                value={v.sucursal_id ?? ''}
                onChange={(e) => setV({ ...v, sucursal_id: e.target.value ? Number(e.target.value) : null })}
                className="rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Todas las sucursales</option>
                {sucursales.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </select>
              {errores.sucursal_id && <span className="text-xs text-red-600">{errores.sucursal_id}</span>}
            </label>
          )}
        </div>
        {cuenta && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={v.activa} onChange={(e) => setV({ ...v, activa: e.target.checked })} className="size-4 accent-tinta" />
            Activa (si la desactivas, ya no se elige al registrar pagos; los recibos viejos la conservan)
          </label>
        )}
        <div className="flex gap-2">
          <Boton type="submit" cargando={guardar.isPending}>
            {cuenta ? 'Guardar cambios' : 'Agregar cuenta'}
          </Boton>
          <Boton type="button" variante="secundario" onClick={alTerminar}>
            Cancelar
          </Boton>
        </div>
      </form>
    </Tarjeta>
  )
}
