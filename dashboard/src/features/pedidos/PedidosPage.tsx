import { useEffect, useState } from 'react'
import { Inbox, Search } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { useUsuario } from '@/features/auth/contexto'
import { useSucursalActual } from '@/features/sucursales/contexto'
import { POR_PAGINA, useBandeja, type EstadoPedido, type FilaBandeja } from '@/features/pedidos/api'
import { EstadoPedidoInsignia } from '@/features/pedidos/EstadoPedidoInsignia'
import { formatoFechaHora } from '@/lib/fecha'
import { formatoCOP } from '@/lib/formato'

// Primero lo que pide atención: los nuevos y los que están en negociación.
const pestanas: { valor: EstadoPedido | undefined; texto: string }[] = [
  { valor: undefined, texto: 'Todos' },
  { valor: 'pendiente', texto: 'Nuevos' },
  { valor: 'en_negociacion', texto: 'En negociación' },
  { valor: 'confirmado', texto: 'Confirmados' },
  { valor: 'entregado', texto: 'Entregados' },
  { valor: 'rechazado', texto: 'Rechazados' },
  { valor: 'cancelado', texto: 'Cancelados' },
]

export function PedidosPage() {
  const usuario = useUsuario()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  // El superadmin y el operador sin distribuidora ven los pedidos de todas.
  const conProveedor = usuario.proveedor_id === null
  const { actual, sucursales } = useSucursalActual()
  const conSucursal = !conProveedor && actual === null && sucursales.length > 1

  const estado = (params.get('estado') as EstadoPedido | null) ?? undefined
  const q = params.get('q') ?? ''
  const pagina = Math.max(1, Number(params.get('pagina')) || 1)

  const [texto, setTexto] = useState(q)
  useEffect(() => {
    const t = setTimeout(() => {
      if (texto.trim() === q) return
      setParams((p) => {
        if (texto.trim()) p.set('q', texto.trim())
        else p.delete('q')
        p.delete('pagina')
        return p
      }, { replace: true })
    }, 300)
    return () => clearTimeout(t)
  }, [texto, q, setParams])

  const consulta = useBandeja({ estado, q, pagina })
  const datos = consulta.data

  function cambiarEstado(e: EstadoPedido | undefined) {
    setParams((p) => {
      if (e) p.set('estado', e)
      else p.delete('estado')
      p.delete('pagina')
      return p
    })
  }

  function irAPagina(n: number) {
    setParams((p) => {
      p.set('pagina', String(n))
      return p
    })
  }

  const totalGeneral = datos ? Object.values(datos.por_estado).reduce((a, b) => a + b, 0) : 0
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

  const desde = datos ? (datos.pagina - 1) * datos.por_pagina + 1 : 0
  const hasta = datos ? Math.min(datos.pagina * datos.por_pagina, datos.total) : 0
  const totalPaginas = datos ? Math.max(1, Math.ceil(datos.total / POR_PAGINA)) : 1
  const columnas = conProveedor ? 6 : 5

  return (
    <>
      <PageHeader titulo="Pedidos" icono={Inbox} />

      {consulta.isError && (
        <div className="mb-4">
          <Alerta tipo="error">No pudimos cargar los pedidos. {consulta.error.message}</Alerta>
        </div>
      )}

      <Tarjeta className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-zinc-200 px-3 pt-2 lg:flex-row lg:items-center lg:justify-between">
          <nav className="-mb-px flex gap-1 overflow-x-auto" aria-label="Filtrar por estado">
            {pestanas.map((p) => {
              const activa = p.valor === estado
              const cantidad = p.valor ? (datos?.por_estado[p.valor] ?? 0) : totalGeneral
              return (
                <button
                  key={p.texto}
                  onClick={() => cambiarEstado(p.valor)}
                  aria-current={activa ? 'page' : undefined}
                  className={`flex shrink-0 items-center gap-1.5 rounded-t-md border-b-2 px-3 py-2 text-sm ${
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
          <label className="mb-2 flex items-center gap-2 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm focus-within:border-marca-texto focus-within:ring-2 focus-within:ring-marca/50 lg:w-64">
            <Search className="size-4 text-zinc-500" aria-hidden="true" />
            <input
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Buscar ferretería"
              aria-label="Buscar por ferretería"
              className="w-full bg-transparent outline-none"
            />
          </label>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs text-zinc-600">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">Pedido</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Ferretería</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Estado</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Productos</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Total sin IVA</th>
                {conProveedor && <th scope="col" className="px-4 py-2.5 font-medium">Distribuidora</th>}
              </tr>
            </thead>
            <tbody className={`divide-y divide-zinc-100 ${consulta.isFetching && !consulta.isPending ? 'opacity-60' : ''}`}>
              {consulta.isPending &&
                Array.from({ length: 5 }, (_, i) => (
                  <tr key={i} aria-hidden="true">
                    <td className="px-4 py-3" colSpan={columnas}>
                      <div className="h-4 w-2/3 animate-pulse rounded bg-zinc-100" />
                    </td>
                  </tr>
                ))}
              {datos?.items.map((f) => (
                <Fila key={f.id} fila={f} conProveedor={conProveedor}
                  conSucursal={conSucursal} onAbrir={() => navigate(`/pedidos/${f.id}`)} />
              ))}
            </tbody>
          </table>
        </div>

        {datos && datos.total === 0 && (
          <div className="px-4 py-12 text-center">
            <p className="text-sm font-medium">Ningún pedido en esta vista</p>
            <p className="mt-1 text-sm text-zinc-500">Revisa la pestaña seleccionada o cómo escribiste el nombre de la ferretería.</p>
            <button
              onClick={() => {
                setTexto('')
                setParams(new URLSearchParams())
              }}
              className="mt-3 text-sm font-medium text-marca-texto hover:underline"
            >
              Ver todos los pedidos
            </button>
          </div>
        )}

        {datos && datos.total > 0 && (
          <div className="flex items-center justify-between border-t border-zinc-200 px-4 py-2.5 text-sm text-zinc-600">
            <span>
              {desde}–{hasta} de {datos.total}
            </span>
            <div className="flex gap-2">
              <button
                onClick={() => irAPagina(pagina - 1)}
                disabled={pagina <= 1}
                className="rounded-md border border-zinc-300 px-2.5 py-1 hover:bg-zinc-50 disabled:opacity-40"
              >
                Anterior
              </button>
              <button
                onClick={() => irAPagina(pagina + 1)}
                disabled={pagina >= totalPaginas}
                className="rounded-md border border-zinc-300 px-2.5 py-1 hover:bg-zinc-50 disabled:opacity-40"
              >
                Siguiente
              </button>
            </div>
          </div>
        )}
      </Tarjeta>
    </>
  )
}

function Fila({
  fila: f,
  conProveedor,
  conSucursal,
  onAbrir,
}: {
  fila: FilaBandeja
  conProveedor: boolean
  conSucursal: boolean
  onAbrir: () => void
}) {
  const nuevo = f.estado === 'pendiente'
  return (
    <tr onClick={onAbrir} className="cursor-pointer hover:bg-zinc-50">
      <td className="px-4 py-3">
        {/* El enlace hace la fila navegable con teclado y lector de pantalla. */}
        <Link
          to={`/pedidos/${f.id}`}
          onClick={(e) => e.stopPropagation()}
          className={`text-zinc-900 hover:underline ${nuevo ? 'font-semibold' : 'font-medium'}`}
        >
          #{f.pedido_id}
        </Link>
        <p className="text-xs text-zinc-500">
          {formatoFechaHora(f.creado_en)}
          {conSucursal && ` · ${f.sucursal.nombre}`}
        </p>
      </td>
      <td className="px-4 py-3">
        <span className={nuevo ? 'font-semibold' : ''}>{f.cliente.razon_social}</span>
        <p className="text-xs text-zinc-500">{f.cliente.ciudad}</p>
      </td>
      <td className="px-4 py-3">
        <EstadoPedidoInsignia estado={f.estado} />
      </td>
      <td className="px-4 py-3 text-right tabular-nums">{f.productos}</td>
      <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">
        {f.total_sin_iva > 0 ? formatoCOP(f.total_sin_iva) : '—'}
        {f.sin_precio > 0 && (
          <span className="block text-xs text-zinc-500">
            {f.sin_precio === 1 ? '+ 1 sin precio' : `+ ${f.sin_precio} sin precio`}
          </span>
        )}
      </td>
      {conProveedor && (
        <td className="px-4 py-3 text-zinc-600">
          {f.proveedor.nombre}
          {f.sucursal.nombre !== f.proveedor.nombre && <span className="block text-xs text-zinc-500">{f.sucursal.nombre}</span>}
        </td>
      )}
    </tr>
  )
}
