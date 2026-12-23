import { useState } from 'react'
import { MapPin, Truck } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Insignia } from '@/components/ui/Insignia'
import { useUsuario } from '@/features/auth/contexto'
import { puede } from '@/features/auth/permisos'
import { FormularioGuia } from '@/features/despachos/GuiaDelPedido'
import { generaGuias, useDespachos, type Despacho, type FiltroGuia } from '@/features/despachos/api'
import { useSucursalActual } from '@/features/sucursales/contexto'
import { formatoCOP } from '@/lib/formato'

const pestanas: { valor: FiltroGuia | undefined; texto: string }[] = [
  { valor: undefined, texto: 'Todos' },
  { valor: 'sin', texto: 'Sin guía' },
  { valor: 'con', texto: 'Con guía' },
]

// Despachos: lo confirmado que falta entregar, para organizar la salida del día
// (docs/plan-fase4-despacho.md). Es lo que ve un usuario que solo reparte.
export function DespachosPage() {
  const usuario = useUsuario()
  const { sucursales } = useSucursalActual()
  const [params, setParams] = useSearchParams()
  const filtro = pestanas.find((p) => p.valor === params.get('guia'))?.valor
  const consulta = useDespachos(filtro)
  const items = consulta.data?.items
  const verPedido = puede(usuario, 'pedidos:ver')
  const genera = generaGuias(usuario)

  if (items && items.length === 0 && !filtro) {
    return (
      <>
        <PageHeader titulo="Despachos" icono={Truck} />
        <EstadoVacio
          icono={Truck}
          titulo="No hay nada por despachar"
          descripcion="Cuando confirmes un pedido, aparece aquí hasta que lo marques como entregado. Desde cada uno generas su guía."
        />
      </>
    )
  }

  return (
    <>
      <PageHeader titulo="Despachos" icono={Truck} />
      {consulta.isError && (
        <div className="mb-4">
          <Alerta tipo="error">No pudimos cargar los despachos. {consulta.error.message}</Alerta>
        </div>
      )}
      <Tarjeta className="overflow-hidden">
        <nav className="-mb-px flex gap-1 overflow-x-auto border-b border-zinc-200 px-3 pt-2" aria-label="Filtrar despachos">
          {pestanas.map((p) => {
            const activa = p.valor === filtro
            return (
              <button
                key={p.texto}
                onClick={() =>
                  setParams((x) => {
                    if (p.valor) x.set('guia', p.valor)
                    else x.delete('guia')
                    return x
                  })
                }
                aria-current={activa ? 'page' : undefined}
                className={`shrink-0 rounded-t-md border-b-2 px-3 py-2 text-sm ${
                  activa ? 'border-tinta font-semibold text-zinc-900' : 'border-transparent text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {p.texto}
              </button>
            )
          })}
        </nav>
        {!items ? (
          <div className="h-40 animate-pulse bg-white" aria-label="Cargando despachos" />
        ) : items.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-zinc-600">
            {filtro === 'sin' ? 'Todo lo confirmado ya tiene guía.' : 'Ningún pedido por entregar tiene guía todavía.'}
          </p>
        ) : (
          <ul className="divide-y divide-zinc-100">
            {items.map((d) => (
              <Fila key={d.subpedido_id} d={d} verPedido={verPedido} genera={genera} conSucursal={sucursales.length > 1} />
            ))}
          </ul>
        )}
      </Tarjeta>
    </>
  )
}

function Fila({ d, verPedido, genera, conSucursal }: { d: Despacho; verPedido: boolean; genera: boolean; conSucursal: boolean }) {
  const [generando, setGenerando] = useState(false)
  if (generando) {
    return (
      <li className="px-4 py-3 text-sm">
        <p className="mb-3 font-medium">
          Guía del pedido #{d.pedido_id} · {d.cliente}
        </p>
        <div className="max-w-md">
          <FormularioGuia subpedidoId={d.subpedido_id} onCancelar={() => setGenerando(false)} />
        </div>
      </li>
    )
  }
  return (
    <li className="flex flex-col gap-2 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="font-medium">
          {verPedido ? (
            <Link to={`/pedidos/${d.subpedido_id}`} className="hover:underline">
              Pedido #{d.pedido_id} · {d.cliente}
            </Link>
          ) : (
            <>
              Pedido #{d.pedido_id} · {d.cliente}
            </>
          )}
        </p>
        <p className="truncate text-zinc-600">
          {d.direccion}
          {d.municipio && ` · ${d.municipio}`}
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-zinc-500">
          <span className="tabular-nums">{formatoCOP(d.total)}</span>
          {d.entrega_reportada_en && <Insignia tono="verde">Entrega reportada: confírmala</Insignia>}
          {d.forma_pago === 'contado' && <Insignia tono="amarillo">Cobrar al entregar</Insignia>}
          {!d.con_ubicacion && <Insignia>Sin ubicación</Insignia>}
          <Insignia tono={d.dias >= 3 ? 'rojo' : 'gris'}>
            {d.dias === 0 ? 'Confirmado hoy' : d.dias === 1 ? 'Hace 1 día' : `Hace ${d.dias} días`}
          </Insignia>
          {conSucursal && <span>{d.sucursal}</span>}
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        <a
          href={d.enlace_maps}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-1.5 font-medium shadow-xs hover:bg-zinc-50"
        >
          <MapPin className="size-4" aria-hidden="true" /> Maps
        </a>
        {d.guia ? (
          <Link
            to={`/guias/${d.guia.id}`}
            className="inline-flex items-center rounded-lg bg-tinta px-3 py-1.5 font-semibold text-white shadow-sm hover:bg-tinta-hover"
          >
            {d.guia.numero}
          </Link>
        ) : genera ? (
          <button
            onClick={() => setGenerando(true)}
            className="inline-flex items-center rounded-lg border border-zinc-300 px-3 py-1.5 font-medium shadow-xs hover:bg-zinc-50"
          >
            Generar guía
          </button>
        ) : (
          <Insignia>Sin guía</Insignia>
        )}
      </div>
    </li>
  )
}
