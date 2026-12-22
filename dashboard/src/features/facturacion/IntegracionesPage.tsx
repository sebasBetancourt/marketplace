import { useState, type FormEvent } from 'react'
import { CheckCircle2, Plug, Plus, TriangleAlert } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { Insignia } from '@/components/ui/Insignia'
import { Selector } from '@/components/ui/Selector'
import {
  useConexiones,
  useConfigurarSucursal,
  useFacturacionSucursales,
  useGuardarConexion,
  useRangos,
  type ConexionFactus,
  type ConfigFacturacionSucursal,
  type RangoFactus,
} from '@/features/facturacion/api'
import { esErrorApi } from '@/lib/api/errores'
import { formatoFechaHora } from '@/lib/fecha'

// Integraciones (docs/plan-fase6-7-facturacion.md, D1 y D2): el dueño pone las
// credenciales de Factus, elige la versión y el ambiente, prueba la conexión y
// elige por sucursal la conexión y los rangos. Los secretos nunca vuelven.
export function IntegracionesPage() {
  const conexiones = useConexiones()
  const [editando, setEditando] = useState<ConexionFactus | 'nueva' | null>(null)
  const lista = conexiones.data?.items ?? []

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        titulo="Integraciones"
        icono={Plug}
        acciones={
          editando === null && (
            <Boton onClick={() => setEditando('nueva')}>
              <Plus className="mr-1.5 size-4" aria-hidden="true" /> Conectar Factus
            </Boton>
          )
        }
      />
      <p className="mb-4 text-sm text-zinc-600">
        Factus emite las facturas electrónicas ante la DIAN. Cada conexión es una empresa (un NIT) en Factus; varias sucursales
        pueden compartir una o tener la suya.
      </p>
      {conexiones.isError && <Alerta tipo="error">No pudimos cargar las integraciones. {conexiones.error.message}</Alerta>}
      {editando !== null && (
        <FormConexion conexion={editando === 'nueva' ? null : editando} onListo={() => setEditando(null)} />
      )}
      <div className="mt-4 flex flex-col gap-3">
        {lista.map((c) => (
          <Tarjeta key={c.id} className="flex flex-col gap-2 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2 font-semibold">
                {c.nombre}
                <Insignia tono={c.ambiente === 'produccion' ? 'verde' : 'amarillo'}>{c.ambiente === 'produccion' ? 'Producción' : 'Sandbox'}</Insignia>
                <Insignia>{c.version}</Insignia>
                {!c.activa && <Insignia tono="rojo">Inactiva</Insignia>}
              </p>
              <p className="text-zinc-600">
                {c.usuario} · {c.sucursales === 1 ? '1 sucursal' : `${c.sucursales} sucursales`}
              </p>
              {c.ultimo_error ? (
                <p className="mt-1 flex items-center gap-1 text-red-700">
                  <TriangleAlert className="size-4 shrink-0" aria-hidden="true" /> {c.ultimo_error}
                </p>
              ) : (
                c.verificada_en && (
                  <p className="mt-1 flex items-center gap-1 text-green-800">
                    <CheckCircle2 className="size-4" aria-hidden="true" /> Conectada · probada el {formatoFechaHora(c.verificada_en)}
                  </p>
                )
              )}
            </div>
            <Boton variante="secundario" onClick={() => setEditando(c)}>
              Editar
            </Boton>
          </Tarjeta>
        ))}
        {conexiones.isSuccess && lista.length === 0 && editando === null && (
          <Tarjeta className="p-6 text-center text-sm text-zinc-600">Aún no hay conexiones. Conecta tu cuenta de Factus para facturar.</Tarjeta>
        )}
      </div>
      {lista.length > 0 && <Sucursales conexiones={lista} />}
    </div>
  )
}

function FormConexion({ conexion, onListo }: { conexion: ConexionFactus | null; onListo: () => void }) {
  const guardar = useGuardarConexion(conexion?.id)
  const [v, setV] = useState({
    nombre: conexion?.nombre ?? '',
    version: conexion?.version ?? 'v2',
    ambiente: conexion?.ambiente ?? 'sandbox',
    client_id: conexion?.client_id ?? '',
    client_secret: '',
    usuario: conexion?.usuario ?? '',
    password: '',
    activa: conexion?.activa ?? true,
  })
  const [rangos, setRangos] = useState<RangoFactus[] | null>(null)
  const campo = guardar.isError && esErrorApi(guardar.error) ? guardar.error.campo : undefined
  const error = (c: string) => (campo === c ? guardar.error?.message : undefined)

  function enviar(e: FormEvent) {
    e.preventDefault()
    setRangos(null)
    guardar.mutate(
      { ...v, client_secret: v.client_secret || undefined, password: v.password || undefined },
      { onSuccess: (r) => setRangos(r.rangos) },
    )
  }

  return (
    <Tarjeta className="p-5">
      <form onSubmit={enviar} className="flex flex-col gap-4 text-sm">
        <h2 className="font-semibold">{conexion ? `Editar ${conexion.nombre}` : 'Conectar Factus'}</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="sm:col-span-3">
            <Campo etiqueta="Nombre" value={v.nombre} onChange={(e) => setV({ ...v, nombre: e.target.value })} maxLength={60} placeholder="El de la empresa en Factus" error={error('nombre')} />
          </div>
          <Selector etiqueta="Versión de la API" value={v.version} onChange={(e) => setV({ ...v, version: e.target.value as 'v2' })}>
            <option value="v2">v2</option>
          </Selector>
          <Selector etiqueta="Ambiente" value={v.ambiente} onChange={(e) => setV({ ...v, ambiente: e.target.value as 'sandbox' | 'produccion' })}>
            <option value="sandbox">Sandbox (pruebas)</option>
            <option value="produccion">Producción (DIAN)</option>
          </Selector>
          <Selector etiqueta="Estado" value={v.activa ? 'si' : 'no'} onChange={(e) => setV({ ...v, activa: e.target.value === 'si' })}>
            <option value="si">Activa</option>
            <option value="no">Inactiva</option>
          </Selector>
        </div>
        {v.ambiente === 'produccion' && (
          <Alerta tipo="aviso">En producción las facturas van a la DIAN y no se pueden borrar: solo se corrigen con notas.</Alerta>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="Client ID" value={v.client_id} onChange={(e) => setV({ ...v, client_id: e.target.value })} autoComplete="off" error={error('client_id')} />
          <Campo
            etiqueta="Client Secret"
            type="password"
            value={v.client_secret}
            onChange={(e) => setV({ ...v, client_secret: e.target.value })}
            autoComplete="new-password"
            placeholder={conexion ? 'Sin cambios' : ''}
            error={error('client_secret')}
          />
          <Campo etiqueta="Correo de la cuenta de Factus" type="email" value={v.usuario} onChange={(e) => setV({ ...v, usuario: e.target.value })} autoComplete="off" error={error('usuario')} />
          <Campo
            etiqueta="Contraseña de Factus"
            type="password"
            value={v.password}
            onChange={(e) => setV({ ...v, password: e.target.value })}
            autoComplete="new-password"
            placeholder={conexion ? 'Sin cambios' : ''}
            error={error('password')}
          />
        </div>
        <p className="text-xs text-zinc-500">Las credenciales se guardan cifradas y nunca se vuelven a mostrar.</p>
        {guardar.isError && !campo && <Alerta tipo="error">{guardar.error.message}</Alerta>}
        {guardar.isSuccess && rangos !== null && (
          <Alerta tipo={rangos.length > 0 ? 'info' : 'aviso'}>
            {rangos.length > 0
              ? `Conectada: Factus tiene ${rangos.length} rangos de numeración activos.`
              : 'Guardada, pero no se pudo probar: revisa el error en la conexión.'}
          </Alerta>
        )}
        <div className="flex gap-2">
          <Boton type="submit" cargando={guardar.isPending}>
            Guardar y probar
          </Boton>
          <Boton type="button" variante="secundario" onClick={onListo}>
            {guardar.isSuccess ? 'Listo' : 'Cancelar'}
          </Boton>
        </div>
      </form>
    </Tarjeta>
  )
}

function Sucursales({ conexiones }: { conexiones: ConexionFactus[] }) {
  const config = useFacturacionSucursales()
  return (
    <div className="mt-6">
      <h2 className="mb-2 text-sm font-semibold">Facturación por sucursal</h2>
      <div className="flex flex-col gap-3">
        {config.data?.items.map((s) => <ConfigSucursal key={s.sucursal_id} s={s} conexiones={conexiones} />)}
      </div>
    </div>
  )
}

function ConfigSucursal({ s, conexiones }: { s: ConfigFacturacionSucursal; conexiones: ConexionFactus[] }) {
  const guardar = useConfigurarSucursal(s.sucursal_id)
  const [conexion, setConexion] = useState<number | null>(s.conexion_id)
  const rangos = useRangos(conexion)
  const [elegidos, setElegidos] = useState({
    factura: s.rango_factura?.id ?? 0,
    credito: s.rango_nota_credito?.id ?? 0,
    debito: s.rango_nota_debito?.id ?? 0,
    soporte: s.rango_documento_soporte?.id ?? 0,
    ajuste: s.rango_nota_ajuste?.id ?? 0,
  })
  const [confirmo, setConfirmo] = useState(false)
  const lista = rangos.data?.items ?? []
  const produccion = conexiones.find((c) => c.id === conexion)?.ambiente === 'produccion'
  const rango = (id: number) => {
    const r = lista.find((x) => x.id === id)
    return r ? { id: r.id, prefijo: r.prefijo } : null
  }

  return (
    <Tarjeta className="flex flex-col gap-3 p-4 text-sm">
      <p className="flex items-center gap-2 font-semibold">
        {s.sucursal}
        {s.ambiente && <Insignia tono={s.ambiente === 'produccion' ? 'verde' : 'amarillo'}>{s.ambiente === 'produccion' ? 'Producción' : 'Sandbox'}</Insignia>}
      </p>
      <Selector etiqueta="Conexión" value={conexion ?? ''} onChange={(e) => setConexion(e.target.value ? Number(e.target.value) : null)}>
        <option value="">Sin facturación electrónica</option>
        {conexiones
          .filter((c) => c.activa)
          .map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre} ({c.ambiente === 'produccion' ? 'producción' : 'sandbox'})
            </option>
          ))}
      </Selector>
      {conexion !== null && rangos.isError && <Alerta tipo="error">{rangos.error.message}</Alerta>}
      {conexion !== null && rangos.isSuccess && (
        <div className="grid gap-3 sm:grid-cols-3">
          {(
            [
              ['factura', 'Rango de facturas'],
              ['credito', 'Rango de notas crédito'],
              ['debito', 'Rango de notas débito'],
              ['soporte', 'Rango de documentos soporte'],
              ['ajuste', 'Rango de notas de ajuste'],
            ] as const
          ).map(([clave, etiqueta]) => (
            <Selector key={clave} etiqueta={etiqueta} value={elegidos[clave] || ''} onChange={(e) => setElegidos({ ...elegidos, [clave]: Number(e.target.value) })}>
              <option value="">Elige el rango</option>
              {lista.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.prefijo} · {r.documento}
                </option>
              ))}
            </Selector>
          ))}
        </div>
      )}
      {produccion && conexion !== s.conexion_id && (
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={confirmo} onChange={(e) => setConfirmo(e.target.checked)} className="mt-0.5 size-4 accent-tinta" />
          <span>Confirmo que esta sucursal va a emitir facturas reales ante la DIAN.</span>
        </label>
      )}
      {guardar.isError && <Alerta tipo="error">{guardar.error.message}</Alerta>}
      {guardar.isSuccess && <Alerta tipo="info">Guardado.</Alerta>}
      <Boton
        className="w-fit"
        cargando={guardar.isPending}
        onClick={() =>
          guardar.mutate({
            conexion_id: conexion,
            rango_factura: rango(elegidos.factura),
            rango_nota_credito: rango(elegidos.credito),
            rango_nota_debito: rango(elegidos.debito),
            rango_documento_soporte: rango(elegidos.soporte),
            rango_nota_ajuste: rango(elegidos.ajuste),
            confirmo_produccion: confirmo || (produccion && conexion === s.conexion_id),
          })
        }
      >
        Guardar
      </Boton>
    </Tarjeta>
  )
}
