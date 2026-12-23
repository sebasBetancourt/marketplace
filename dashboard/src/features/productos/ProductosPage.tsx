import { useEffect, useState } from 'react'
import { Plus, Search, Tag } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import { useSucursalActual } from '@/features/sucursales/contexto'
import { POR_PAGINA, useProductos, type EstadoProducto, type Producto } from '@/features/productos/api'
import { EstadoInsignia } from '@/features/productos/EstadoInsignia'
import { formatoCOP } from '@/lib/formato'

const pestanas: { valor: EstadoProducto | undefined; texto: string }[] = [
  { valor: undefined, texto: 'Todos' },
  { valor: 'activo', texto: 'Activos' },
  { valor: 'inactivo', texto: 'Inactivos' },
  { valor: 'bloqueado', texto: 'Bloqueados' },
]

export function ProductosPage() {
  const usuario = useUsuario()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  // Dueño o equipo de una cuenta ve su catálogo; el superadmin ve todos con la columna de distribuidora.
  const esProveedor = usuario.proveedor_id !== null
  const puedeCrear = gestionaEnCuenta(usuario, 'productos:editar')
  const { actual, sucursales } = useSucursalActual()
  const conSucursal = esProveedor && actual === null && sucursales.length > 1

  // Los filtros viven en la URL: el botón "atrás" y los enlaces compartidos funcionan.
  const estado = (params.get('estado') as EstadoProducto | null) ?? undefined
  const q = params.get('q') ?? ''
  const pagina = Math.max(1, Number(params.get('pagina')) || 1)

  // El buscador espera 300 ms sin teclear antes de consultar.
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

  const consulta = useProductos({ q, estado, pagina })
  const datos = consulta.data
  const sinFiltros = !q && !estado

  function cambiarEstado(e: EstadoProducto | undefined) {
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

  const botonAgregar = puedeCrear && (
    <div className="flex flex-wrap items-center gap-2">
      <Link
        to="/productos/importar"
        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm font-medium text-zinc-800 shadow-xs hover:bg-zinc-50"
      >
        Importar CSV
      </Link>
      <Link
        to="/productos/nuevo"
        className="inline-flex items-center gap-1.5 rounded-lg bg-tinta px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-tinta-hover"
      >
        <Plus className="size-4" aria-hidden="true" /> Agregar producto
      </Link>
    </div>
  )

  // Catálogo vacío de verdad (no por un filtro): estado vacío de la sección.
  if (datos && datos.total === 0 && sinFiltros && pagina === 1) {
    return (
      <>
        <PageHeader titulo="Productos" icono={Tag} />
        <EstadoVacio
          icono={Tag}
          titulo={puedeCrear ? 'Agrega tus productos al catálogo' : 'Todavía no hay productos'}
          descripcion={
            puedeCrear
              ? 'Crea tus productos con su precio e IVA. Apenas los actives, las ferreterías los verán en la tienda.'
              : esProveedor
                ? 'Cuando se agreguen productos en tus sucursales, los verás aquí.'
                : 'Cuando las distribuidoras suban sus catálogos, los verás aquí para revisarlos y bloquear lo que incumpla las reglas.'
          }
          accion={botonAgregar || undefined}
        />
      </>
    )
  }

  const desde = datos ? (datos.pagina - 1) * datos.por_pagina + 1 : 0
  const hasta = datos ? Math.min(datos.pagina * datos.por_pagina, datos.total) : 0
  const totalPaginas = datos ? Math.max(1, Math.ceil(datos.total / POR_PAGINA)) : 1

  return (
    <>
      <PageHeader titulo="Productos" icono={Tag} acciones={botonAgregar} />

      {consulta.isError && (
        <div className="mb-4">
          <Alerta tipo="error">No pudimos cargar los productos. {consulta.error.message}</Alerta>
        </div>
      )}

      <Tarjeta className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-zinc-200 px-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
          <nav className="-mb-px flex gap-1 overflow-x-auto" aria-label="Filtrar por estado">
            {pestanas.map((p) => {
              const activa = p.valor === estado
              return (
                <button
                  key={p.texto}
                  onClick={() => cambiarEstado(p.valor)}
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
          <label className="mb-2 flex items-center gap-2 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm focus-within:border-marca-texto focus-within:ring-2 focus-within:ring-marca/50 sm:w-72">
            <Search className="size-4 text-zinc-500" aria-hidden="true" />
            <input
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Buscar por nombre, SKU o marca"
              aria-label="Buscar productos"
              className="w-full bg-transparent outline-none"
            />
          </label>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs text-zinc-600">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">Producto</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Estado</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Precio</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Stock</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Categoría</th>
                {!esProveedor && <th scope="col" className="px-4 py-2.5 font-medium">Distribuidora</th>}
              </tr>
            </thead>
            <tbody className={`divide-y divide-zinc-100 ${consulta.isFetching ? 'opacity-60' : ''}`}>
              {consulta.isPending &&
                Array.from({ length: 5 }, (_, i) => (
                  <tr key={i} aria-hidden="true">
                    <td className="px-4 py-3" colSpan={esProveedor ? 5 : 6}>
                      <div className="h-4 w-2/3 animate-pulse rounded bg-zinc-100" />
                    </td>
                  </tr>
                ))}
              {datos?.items.map((p) => (
                <Fila
                  key={p.id}
                  producto={p}
                  conProveedor={!esProveedor}
                  conSucursal={conSucursal}
                  onAbrir={() => navigate(`/productos/${p.id}`)}
                />
              ))}
            </tbody>
          </table>
        </div>

        {datos && datos.total === 0 && (
          <div className="px-4 py-12 text-center">
            <p className="text-sm font-medium">Ningún producto coincide con la búsqueda</p>
            <p className="mt-1 text-sm text-zinc-500">Prueba con otra palabra o revisa la pestaña seleccionada.</p>
            <button
              onClick={() => {
                setTexto('')
                setParams(new URLSearchParams())
              }}
              className="mt-3 text-sm font-medium text-marca-texto hover:underline"
            >
              Quitar filtros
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
  producto: p,
  conProveedor,
  conSucursal,
  onAbrir,
}: {
  producto: Producto
  conProveedor: boolean
  conSucursal: boolean
  onAbrir: () => void
}) {
  return (
    <tr onClick={onAbrir} className="cursor-pointer hover:bg-zinc-50">
      <td className="px-4 py-3">
        {/* El enlace hace la fila navegable con teclado y lector de pantalla. */}
        <Link to={`/productos/${p.id}`} onClick={(e) => e.stopPropagation()} className="font-medium text-zinc-900 hover:underline">
          {p.nombre}
        </Link>
        <p className="text-xs text-zinc-500">
          {p.sku}
          {p.marca && ` · ${p.marca}`}
          {conSucursal && ` · ${p.sucursal_nombre}`}
        </p>
      </td>
      <td className="px-4 py-3">
        <EstadoInsignia estado={p.estado} />
      </td>
      <td className="px-4 py-3 text-right whitespace-nowrap">
        {p.precio === null ? (
          <span className="text-zinc-500">Se negocia</span>
        ) : (
          <>
            {formatoCOP(p.precio)}
            <span className="block text-xs text-zinc-500">{p.iva_pct > 0 ? `+ IVA ${p.iva_pct} %` : 'Sin IVA'}</span>
          </>
        )}
      </td>
      <td className={`px-4 py-3 text-right tabular-nums ${p.stock === 0 ? 'font-medium text-red-700' : ''}`}>
        {p.stock}
        <span className="block text-xs font-normal text-zinc-500">{p.unidad_venta}</span>
      </td>
      <td className="px-4 py-3 text-zinc-600">{p.categoria_nombre ?? '—'}</td>
      {conProveedor && <td className="px-4 py-3 text-zinc-600">{p.proveedor_nombre}</td>}
    </tr>
  )
}
