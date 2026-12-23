import { ChevronRight, CreditCard, Inbox } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { BarraFiltros } from '@/components/filtros/BarraFiltros'
import { Desplegable } from '@/components/filtros/Desplegable'
import { FiltroFechas } from '@/components/filtros/FiltroFechas'
import { Opciones, QuitarFiltro } from '@/components/filtros/Opciones'
import { Ordenar } from '@/components/filtros/Ordenar'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { claseBoton } from '@/components/ui/claseBoton'
import { Paginacion } from '@/components/ui/Paginacion'
import { useUsuario } from '@/features/auth/contexto'
import { POR_PAGINA, useBandeja, type EstadoPedido, type FilaBandeja } from '@/features/pedidos/api'
import { EstadoPedidoInsignia } from '@/features/pedidos/EstadoPedidoInsignia'
import { useSucursalActual } from '@/features/sucursales/contexto'
import { formatoFechaHora, haceCuanto } from '@/lib/fecha'
import { formatoCOP } from '@/lib/formato'
import { textoRango } from '@/lib/textoRango'
import { useFiltrosUrl } from '@/lib/useFiltrosUrl'

// Primero lo que pide atención: los nuevos y los que están en negociación.
const pestanas: { valor: EstadoPedido | ''; texto: string }[] = [
  { valor: '', texto: 'Todos' },
  { valor: 'pendiente', texto: 'Nuevos' },
  { valor: 'en_negociacion', texto: 'En negociación' },
  { valor: 'confirmado', texto: 'Por entregar' },
  { valor: 'entregado', texto: 'Entregados' },
  { valor: 'rechazado', texto: 'Rechazados' },
  { valor: 'cancelado', texto: 'Cancelados' },
]

const formasPago = [
  { valor: 'contado', texto: 'Contado' },
  { valor: 'credito', texto: 'Crédito' },
  { valor: 'sin', texto: 'Sin definir', detalle: 'Todavía sin confirmar' },
]

const ordenes = [
  { valor: 'recientes', texto: 'Más recientes primero' },
  { valor: 'antiguos', texto: 'Más antiguos primero' },
  { valor: 'mayor_valor', texto: 'Mayor valor' },
  { valor: 'menor_valor', texto: 'Menor valor' },
  { valor: 'cliente', texto: 'Ferretería (A–Z)' },
]

// Qué le toca hacer a la distribuidora con cada pedido: el botón de la fila.
const siguiente: Partial<Record<EstadoPedido, string>> = {
  pendiente: 'Responder',
  en_negociacion: 'Confirmar',
  confirmado: 'Entregar',
}

export function PedidosPage() {
  const usuario = useUsuario()
  const navigate = useNavigate()
  const f = useFiltrosUrl()
  // El superadmin y el operador sin distribuidora ven los pedidos de todas.
  const conProveedor = usuario.proveedor_id === null
  const { actual, sucursales } = useSucursalActual()
  const conSucursal = !conProveedor && actual === null && sucursales.length > 1

  const estado = (f.valor('estado') as EstadoPedido) || undefined
  const formaPago = f.valor('forma_pago')
  const desde = f.valor('desde')
  const hasta = f.valor('hasta')
  const orden = f.valor('orden')
  const consulta = useBandeja({ estado, q: f.q, pagina: f.pagina, forma_pago: formaPago, desde, hasta, orden })
  const datos = consulta.data

  const totalGeneral = datos ? Object.values(datos.por_estado).reduce((a, b) => a + b, 0) : 0
  const nuevos = datos?.por_estado.pendiente ?? 0
  if (datos && totalGeneral === 0) {
    return (
      <>
        <PageHeader titulo="Pedidos" icono={Inbox} />
        <EstadoVacio
          icono={Inbox}
          titulo="Aquí llegarán los pedidos de las ferreterías"
          descripcion="Cuando una ferretería envíe un pedido desde la tienda, lo verás aquí para acordar el precio, confirmarlo y marcarlo como entregado."
        />
      </>
    )
  }

  const activos = [
    formaPago && { clave: 'forma_pago', texto: `Pago: ${formasPago.find((x) => x.valor === formaPago)?.texto ?? formaPago}`, onQuitar: () => f.poner({ forma_pago: null }) },
    (desde || hasta) && { clave: 'fecha', texto: `Fecha: ${textoRango(desde, hasta)}`, onQuitar: () => f.poner({ desde: null, hasta: null }) },
    f.q && { clave: 'q', texto: `“${f.q}”`, onQuitar: () => f.setTexto('') },
  ].filter(Boolean) as { clave: string; texto: string; onQuitar: () => void }[]

  return (
    <>
      <PageHeader titulo="Pedidos" icono={Inbox} />

      {nuevos > 0 && estado !== 'pendiente' && (
        <div className="mb-4">
          <Alerta tipo="info">
            {nuevos === 1 ? 'Un pedido nuevo espera' : `${nuevos} pedidos nuevos esperan`} tu respuesta.{' '}
            <button type="button" onClick={() => f.poner({ estado: 'pendiente' })} className="font-medium underline">
              Ver nuevos
            </button>
          </Alerta>
        </div>
      )}
      {consulta.isError && (
        <div className="mb-4">
          <Alerta tipo="error">No pudimos cargar los pedidos. {consulta.error.message}</Alerta>
        </div>
      )}

      <Tarjeta>
        <nav className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-zinc-100 px-3 pt-2 [scrollbar-width:none]" aria-label="Filtrar por estado">
          {pestanas.map((p) => {
            const activa = p.valor === (estado ?? '')
            const cantidad = p.valor ? (datos?.por_estado[p.valor] ?? 0) : totalGeneral
            return (
              <button
                key={p.texto}
                onClick={() => f.poner({ estado: p.valor })}
                aria-current={activa ? 'page' : undefined}
                className={`-mb-px flex shrink-0 items-center gap-1.5 rounded-t-md border-b-2 px-3 py-2 text-sm ${
                  activa ? 'border-tinta font-semibold text-zinc-900' : 'border-transparent text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {p.texto}
                {datos && cantidad > 0 && (
                  <span
                    className={`rounded-full px-1.5 text-xs tabular-nums ${
                      p.valor === 'pendiente' ? 'bg-marca font-semibold text-marca-contraste' : 'bg-zinc-100 text-zinc-700'
                    }`}
                  >
                    {cantidad}
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        <BarraFiltros
          texto={f.texto}
          onTexto={f.setTexto}
          placeholder="Buscar por ferretería o número de pedido"
          filtros={
            <>
              <FiltroFechas desde={desde} hasta={hasta} onCambiar={(d, h) => f.poner({ desde: d, hasta: h })} />
              <Desplegable
                etiqueta="Pago"
                resumen={formasPago.find((x) => x.valor === formaPago)?.texto}
                icono={<CreditCard className="size-4 text-zinc-500" aria-hidden="true" />}
              >
                {(cerrar) => (
                  <>
                    <Opciones
                      titulo="Forma de pago"
                      opciones={formasPago}
                      valor={formaPago}
                      onCambiar={(v) => {
                        f.poner({ forma_pago: v })
                        cerrar()
                      }}
                    />
                    <QuitarFiltro visible={!!formaPago} onQuitar={() => f.poner({ forma_pago: null })} />
                  </>
                )}
              </Desplegable>
              <Ordenar opciones={ordenes} valor={orden} onCambiar={(v) => f.poner({ orden: v })} />
            </>
          }
          activos={activos}
          onLimpiar={() => f.limpiar(['estado'])}
        />

        {/* Celular: una tarjeta por pedido (la tabla no cabe). */}
        <ul className={`divide-y divide-zinc-100 md:hidden ${consulta.isFetching && !consulta.isPending ? 'opacity-60' : ''}`}>
          {consulta.isPending &&
            Array.from({ length: 4 }, (_, i) => (
              <li key={i} className="p-4" aria-hidden="true">
                <div className="h-4 w-2/3 animate-pulse rounded bg-zinc-100" />
              </li>
            ))}
          {datos?.items.map((fila) => <Tarjetita key={fila.id} fila={fila} />)}
        </ul>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs text-zinc-600">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">Pedido</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Ferretería</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Estado</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Total sin IVA</th>
                {conProveedor && <th scope="col" className="px-4 py-2.5 font-medium">Distribuidora</th>}
                <th scope="col" className="px-4 py-2.5 text-right font-medium">
                  <span className="sr-only">Siguiente paso</span>
                </th>
              </tr>
            </thead>
            <tbody className={`divide-y divide-zinc-100 ${consulta.isFetching && !consulta.isPending ? 'opacity-60' : ''}`}>
              {consulta.isPending &&
                Array.from({ length: 6 }, (_, i) => (
                  <tr key={i} aria-hidden="true">
                    <td className="px-4 py-3.5" colSpan={conProveedor ? 6 : 5}>
                      <div className="h-4 w-2/3 animate-pulse rounded bg-zinc-100" />
                    </td>
                  </tr>
                ))}
              {datos?.items.map((fila) => (
                <Fila key={fila.id} fila={fila} conProveedor={conProveedor} conSucursal={conSucursal} onAbrir={() => navigate(`/pedidos/${fila.id}`)} />
              ))}
            </tbody>
          </table>
        </div>

        {datos && datos.total === 0 && (
          <div className="px-4 py-12 text-center">
            <p className="text-sm font-semibold text-zinc-900">Ningún pedido coincide</p>
            <p className="mt-1 text-sm text-zinc-600">Prueba con otra pestaña, quita algún filtro o revisa cómo escribiste la búsqueda.</p>
            <button type="button" onClick={() => f.limpiar()} className={`${claseBoton('secundario')} mt-3`}>
              Ver todos los pedidos
            </button>
          </div>
        )}

        {datos && <Paginacion pagina={f.pagina} porPagina={POR_PAGINA} total={datos.total} onCambiar={f.irAPagina} />}
      </Tarjeta>
    </>
  )
}

function Fila({ fila: f, conProveedor, conSucursal, onAbrir }: { fila: FilaBandeja; conProveedor: boolean; conSucursal: boolean; onAbrir: () => void }) {
  const nuevo = f.estado === 'pendiente'
  const accion = siguiente[f.estado]
  return (
    <tr onClick={onAbrir} className={`group cursor-pointer hover:bg-zinc-50 ${nuevo ? 'bg-red-50/40' : ''}`}>
      <td className="px-4 py-3">
        {/* El enlace hace la fila navegable con teclado y lector de pantalla. */}
        <Link to={`/pedidos/${f.id}`} onClick={(e) => e.stopPropagation()} className={`text-zinc-900 hover:underline ${nuevo ? 'font-bold' : 'font-medium'}`}>
          #{f.pedido_id}
        </Link>
        <p className="text-xs whitespace-nowrap text-zinc-500" title={formatoFechaHora(f.creado_en)}>
          {haceCuanto(f.creado_en)}
          {conSucursal && ` · ${f.sucursal.nombre}`}
        </p>
      </td>
      <td className="max-w-64 px-4 py-3">
        <p className={`truncate ${nuevo ? 'font-semibold' : ''}`}>{f.cliente.razon_social}</p>
        <p className="text-xs text-zinc-500">{f.cliente.ciudad}</p>
      </td>
      <td className="px-4 py-3">
        <div className="flex flex-wrap items-center gap-1">
          <EstadoPedidoInsignia estado={f.estado} />
          {f.forma_pago && (
            <span className="rounded-full border border-zinc-200 px-2 py-0.5 text-xs text-zinc-600">{f.forma_pago === 'credito' ? 'Crédito' : 'Contado'}</span>
          )}
        </div>
      </td>
      <td className="px-4 py-3 text-right whitespace-nowrap">
        <span className="font-medium tabular-nums">{f.total_sin_iva > 0 ? formatoCOP(f.total_sin_iva) : '—'}</span>
        <span className="block text-xs text-zinc-500">
          {f.productos} {f.productos === 1 ? 'producto' : 'productos'}
          {f.sin_precio > 0 && ` · ${f.sin_precio} sin precio`}
        </span>
      </td>
      {conProveedor && (
        <td className="px-4 py-3 text-zinc-600">
          {f.proveedor.nombre}
          {f.sucursal.nombre !== f.proveedor.nombre && <span className="block text-xs text-zinc-500">{f.sucursal.nombre}</span>}
        </td>
      )}
      <td className="px-4 py-3 text-right">
        {accion ? (
          <Link to={`/pedidos/${f.id}`} onClick={(e) => e.stopPropagation()} className={claseBoton(nuevo ? 'primario' : 'secundario', 'slim')}>
            {accion}
          </Link>
        ) : (
          <ChevronRight className="ml-auto size-4 text-zinc-400 group-hover:text-zinc-700" aria-hidden="true" />
        )}
      </td>
    </tr>
  )
}

function Tarjetita({ fila: f }: { fila: FilaBandeja }) {
  const nuevo = f.estado === 'pendiente'
  const accion = siguiente[f.estado]
  return (
    <li className={nuevo ? 'bg-red-50/40' : ''}>
      <Link to={`/pedidos/${f.id}`} className="flex flex-col gap-2 p-4 active:bg-zinc-50">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className={`truncate ${nuevo ? 'font-semibold' : 'font-medium'}`}>{f.cliente.razon_social}</p>
            <p className="text-xs text-zinc-500">
              #{f.pedido_id} · {haceCuanto(f.creado_en)} · {f.cliente.ciudad}
            </p>
          </div>
          <span className="shrink-0 text-right">
            <span className="block font-semibold tabular-nums">{f.total_sin_iva > 0 ? formatoCOP(f.total_sin_iva) : '—'}</span>
            <span className="text-xs text-zinc-500">sin IVA</span>
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            <EstadoPedidoInsignia estado={f.estado} />
            {f.forma_pago && (
              <span className="rounded-full border border-zinc-200 px-2 py-0.5 text-xs text-zinc-600">{f.forma_pago === 'credito' ? 'Crédito' : 'Contado'}</span>
            )}
            {f.sin_precio > 0 && <span className="text-xs text-zinc-500">{f.sin_precio} sin precio</span>}
          </div>
          {accion && <span className={claseBoton(nuevo ? 'primario' : 'secundario', 'slim')}>{accion}</span>}
        </div>
      </Link>
    </li>
  )
}
