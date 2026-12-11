import { useState } from 'react'
import { ArrowLeft, ExternalLink, Store } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { AreaTexto } from '@/components/ui/AreaTexto'
import { Boton } from '@/components/ui/Boton'
import { Insignia } from '@/components/ui/Insignia'
import {
  useEditarProveedor,
  useProveedor,
  useReactivarProveedor,
  useSuspenderProveedor,
  type ProveedorDetalle,
} from '@/features/proveedores/api'
import { FormularioProveedor } from '@/features/proveedores/FormularioProveedor'
import { estadosProveedor } from '@/features/proveedores/visibilidad'
import { esErrorApi } from '@/lib/api/errores'
import { formatoFechaHora } from '@/lib/fecha'
import { urlTienda } from '@/lib/urls'

export function ProveedorPage() {
  const { id } = useParams()
  const consulta = useProveedor(Number(id))

  if (consulta.isError) {
    return (
      <>
        <Volver />
        {esErrorApi(consulta.error, 404) ? (
          <EstadoVacio icono={Store} titulo="No encontramos esta distribuidora" descripcion="Puede que el enlace esté incompleto." />
        ) : (
          <Alerta tipo="error">No pudimos cargar la distribuidora. {consulta.error.message}</Alerta>
        )}
      </>
    )
  }
  if (!consulta.data) {
    return (
      <>
        <Volver />
        <div className="h-64 animate-pulse rounded-xl bg-white" aria-label="Cargando distribuidora" />
      </>
    )
  }
  // Sin key: el formulario compara contra los datos nuevos y muestra "Cambios guardados".
  return <Detalle proveedor={consulta.data} />
}

function Volver() {
  return (
    <Link to="/proveedores" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
      <ArrowLeft className="size-4" aria-hidden="true" /> Proveedores
    </Link>
  )
}

function Detalle({ proveedor: p }: { proveedor: ProveedorDetalle }) {
  const editar = useEditarProveedor(p.id)
  const estado = estadosProveedor[p.estado]

  return (
    <>
      <Volver />
      <PageHeader titulo={p.nombre} icono={Store} acciones={<Insignia tono={estado.tono}>{estado.texto}</Insignia>} />

      {p.suspension && (
        <div className="mb-4">
          <Alerta tipo="aviso">
            Suspendida el {formatoFechaHora(p.suspension.en)}
            {p.suspension.por && ` por ${p.suspension.por}`}
            {p.suspension.motivo && `: ${p.suspension.motivo}`}. No aparece en la tienda ni recibe pedidos nuevos.
          </Alerta>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_20rem] lg:items-start">
        <div className="min-w-0">
          <FormularioProveedor proveedor={p} guardar={(d, cb) => editar.mutate(d, cb)} guardando={editar.isPending} />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <Tarjeta className="p-4 text-sm">
            <h2 className="mb-3 font-semibold">Actividad</h2>
            <dl className="grid grid-cols-2 gap-3">
              {[
                ['Productos en la tienda', p.productos_activos],
                ['Pedidos recibidos', p.pedidos],
                ['Clientes', p.clientes],
                ['Usuarios activos', p.usuarios],
              ].map(([etiqueta, valor]) => (
                <div key={etiqueta}>
                  <dt className="text-xs text-zinc-500">{etiqueta}</dt>
                  <dd className="text-lg font-semibold tabular-nums">{valor}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-xs text-zinc-500">Se registró el {formatoFechaHora(p.creado_en)}</p>
            {p.estado !== 'suspendido' && (
              <a
                href={`${urlTienda}/proveedores/${p.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex items-center gap-1 font-medium text-marca-texto hover:underline"
              >
                Ver en la tienda <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
            )}
          </Tarjeta>
          <Suspension proveedor={p} />
        </div>
      </div>
    </>
  )
}

function Suspension({ proveedor: p }: { proveedor: ProveedorDetalle }) {
  const suspender = useSuspenderProveedor(p.id)
  const reactivar = useReactivarProveedor(p.id)
  const [abierto, setAbierto] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState<string | null>(null)

  if (p.estado === 'suspendido') {
    return (
      <Tarjeta className="p-4 text-sm">
        <h2 className="mb-2 font-semibold">Reactivar</h2>
        <p className="mb-3 text-zinc-600">Vuelve a aparecer en la tienda y a recibir pedidos.</p>
        {error && (
          <div className="mb-3">
            <Alerta tipo="error">{error}</Alerta>
          </div>
        )}
        <Boton onClick={() => reactivar.mutate(undefined, { onError: (e) => setError(e.message) })} cargando={reactivar.isPending}>
          Reactivar distribuidora
        </Boton>
      </Tarjeta>
    )
  }

  return (
    <Tarjeta className="p-4 text-sm">
      <h2 className="mb-2 font-semibold">Suspender</h2>
      <p className="mb-3 text-zinc-600">
        Para distribuidoras que incumplen las reglas de la tienda. Sale de la tienda al instante y no recibe pedidos nuevos; los
        que ya tiene siguen su curso.
      </p>
      {!abierto ? (
        <button onClick={() => setAbierto(true)} className="font-medium text-red-700 hover:underline">
          Suspender distribuidora
        </button>
      ) : (
        <div className="flex flex-col gap-3">
          <AreaTexto
            etiqueta="Motivo"
            ayuda="La distribuidora lo verá en su dashboard."
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            maxLength={500}
            rows={3}
            error={error ?? undefined}
          />
          <div className="flex gap-2">
            <button
              onClick={() => {
                setError(null)
                suspender.mutate(motivo, { onError: (e) => setError(e.message) })
              }}
              disabled={suspender.isPending}
              className="rounded-lg bg-red-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60"
            >
              {suspender.isPending ? 'Un momento…' : 'Suspender'}
            </button>
            <Boton variante="texto" onClick={() => setAbierto(false)}>
              Cancelar
            </Boton>
          </div>
        </div>
      )}
    </Tarjeta>
  )
}
