import { useState } from 'react'
import { Boxes, ChevronRight, FolderTree, Package, Plus, Tag, Upload } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { BarraFiltros } from '@/components/filtros/BarraFiltros'
import { Desplegable } from '@/components/filtros/Desplegable'
import { Opciones, QuitarFiltro } from '@/components/filtros/Opciones'
import { Ordenar } from '@/components/filtros/Ordenar'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { claseBoton } from '@/components/ui/claseBoton'
import { Insignia } from '@/components/ui/Insignia'
import { Paginacion } from '@/components/ui/Paginacion'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta, puede } from '@/features/auth/permisos'
import { useCategorias } from '@/features/categorias/api'
import { ordenarArbol } from '@/features/categorias/arbol'
import { POR_PAGINA, useProductos, type EstadoProducto, type FiltroProductos, type Producto } from '@/features/productos/api'
import { EstadoInsignia } from '@/features/productos/EstadoInsignia'
import { useSucursalActual } from '@/features/sucursales/contexto'
import { formatoCOP } from '@/lib/formato'
import { urlArchivo } from '@/lib/urls'
import { useFiltrosUrl } from '@/lib/useFiltrosUrl'

const pestanas: { valor: EstadoProducto | ''; texto: string }[] = [
  { valor: '', texto: 'Todos' },
  { valor: 'activo', texto: 'En la tienda' },
  { valor: 'inactivo', texto: 'Ocultos' },
  { valor: 'bloqueado', texto: 'Bloqueados' },
]

const filtrosStock = [
  { valor: 'disponible', texto: 'Con existencias' },
  { valor: 'bajo', texto: 'Stock bajo', detalle: 'En el mínimo o por debajo' },
  { valor: 'agotado', texto: 'Agotados' },
]

const ordenes = [
  { valor: 'recientes', texto: 'Editados recientemente' },
  { valor: 'nombre', texto: 'Nombre (A–Z)' },
  { valor: 'precio_asc', texto: 'Precio: menor a mayor' },
  { valor: 'precio_desc', texto: 'Precio: mayor a menor' },
  { valor: 'stock_asc', texto: 'Menos existencias primero' },
]

export function ProductosPage() {
  const usuario = useUsuario()
  const navigate = useNavigate()
  const f = useFiltrosUrl()
  // Dueño o equipo de una cuenta ve su catálogo; el superadmin ve todos con la columna de distribuidora.
  const esProveedor = usuario.proveedor_id !== null
  const puedeCrear = gestionaEnCuenta(usuario, 'productos:editar')
  const veStock = puede(usuario, 'stock:ver')
  const { actual, sucursales } = useSucursalActual()
  const conSucursal = esProveedor && actual === null && sucursales.length > 1
  const categorias = useCategorias()

  const estado = (f.valor('estado') as EstadoProducto) || undefined
  const categoria = Number(f.valor('categoria')) || undefined
  const stock = (f.valor('stock') as FiltroProductos['stock']) || undefined
  const orden = (f.valor('orden') as FiltroProductos['orden']) || undefined
  const consulta = useProductos({ q: f.q, estado, pagina: f.pagina, categoria, stock, orden })
  const datos = consulta.data
  const sinFiltros = !f.q && !estado && !categoria && !stock

  const arbol = ordenarArbol(categorias.data ?? [])
  const nombreCategoria = arbol.find((n) => n.categoria.id === categoria)?.ruta

  const acciones = puedeCrear && (
    <div className="flex flex-wrap items-center gap-2">
      <Link to="/productos/importar" className={claseBoton('secundario')}>
        <Upload className="size-4" aria-hidden="true" /> Importar CSV
      </Link>
      <Link to="/productos/nuevo" className={claseBoton('primario')}>
        <Plus className="size-4" aria-hidden="true" /> Agregar producto
      </Link>
    </div>
  )

  // Catálogo vacío de verdad (no por un filtro): estado vacío de la sección.
  if (datos && datos.total === 0 && sinFiltros && f.pagina === 1) {
    return (
      <>
        <PageHeader titulo="Productos" icono={Tag} />
        <EstadoVacio
          icono={Tag}
          titulo={puedeCrear ? 'Agrega tus productos al catálogo' : 'Todavía no hay productos'}
          descripcion={
            puedeCrear
              ? 'Crea tus productos con su precio e IVA, o súbelos todos con un CSV. Apenas los actives, las ferreterías los verán en la tienda.'
              : esProveedor
                ? 'Cuando se agreguen productos en tus sucursales, los verás aquí.'
                : 'Cuando las distribuidoras suban sus catálogos, los verás aquí para revisarlos y bloquear lo que incumpla las reglas.'
          }
          accion={acciones || undefined}
        />
      </>
    )
  }

  const activos = [
    categoria && { clave: 'categoria', texto: `Categoría: ${nombreCategoria ?? '…'}`, onQuitar: () => f.poner({ categoria: null }) },
    stock && { clave: 'stock', texto: filtrosStock.find((x) => x.valor === stock)?.texto ?? stock, onQuitar: () => f.poner({ stock: null }) },
    f.q && { clave: 'q', texto: `“${f.q}”`, onQuitar: () => f.setTexto('') },
  ].filter(Boolean) as { clave: string; texto: string; onQuitar: () => void }[]

  return (
    <>
      <PageHeader titulo="Productos" icono={Tag} acciones={acciones} />

      {consulta.isError && (
        <div className="mb-4">
          <Alerta tipo="error">No pudimos cargar los productos. {consulta.error.message}</Alerta>
        </div>
      )}

      <Tarjeta>
        <nav className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-zinc-100 px-3 pt-2 [scrollbar-width:none]" aria-label="Filtrar por estado">
          {pestanas.map((p) => {
            const activa = p.valor === (estado ?? '')
            return (
              <button
                key={p.texto}
                onClick={() => f.poner({ estado: p.valor })}
                aria-current={activa ? 'page' : undefined}
                className={`-mb-px shrink-0 rounded-t-md border-b-2 px-3 py-2 text-sm ${
                  activa ? 'border-tinta font-semibold text-zinc-900' : 'border-transparent text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {p.texto}
              </button>
            )
          })}
        </nav>

        <BarraFiltros
          texto={f.texto}
          onTexto={f.setTexto}
          placeholder="Buscar por nombre, SKU o marca"
          filtros={
            <>
              <FiltroCategoria arbol={arbol} valor={categoria} resumen={nombreCategoria} onCambiar={(id) => f.poner({ categoria: id ? String(id) : null })} />
              {veStock && (
                <Desplegable
                  etiqueta="Stock"
                  resumen={filtrosStock.find((x) => x.valor === stock)?.texto}
                  icono={<Boxes className="size-4 text-zinc-500" aria-hidden="true" />}
                >
                  {(cerrar) => (
                    <>
                      <Opciones
                        titulo="Existencias"
                        opciones={filtrosStock}
                        valor={stock ?? ''}
                        onCambiar={(v) => {
                          f.poner({ stock: v })
                          cerrar()
                        }}
                      />
                      <QuitarFiltro visible={!!stock} onQuitar={() => f.poner({ stock: null })} />
                    </>
                  )}
                </Desplegable>
              )}
              <Ordenar opciones={veStock ? ordenes : ordenes.filter((o) => o.valor !== 'stock_asc')} valor={orden ?? ''} onCambiar={(v) => f.poner({ orden: v })} />
            </>
          }
          activos={activos}
          onLimpiar={() => f.limpiar(['estado'])}
        />

        {/* Celular: una fila compacta por producto (la tabla no cabe). */}
        <ul className={`divide-y divide-zinc-100 md:hidden ${consulta.isFetching && !consulta.isPending ? 'opacity-60' : ''}`}>
          {consulta.isPending &&
            Array.from({ length: 4 }, (_, i) => (
              <li key={i} className="flex items-center gap-3 p-4" aria-hidden="true">
                <div className="size-12 animate-pulse rounded-lg bg-zinc-100" />
                <div className="h-4 w-1/2 animate-pulse rounded bg-zinc-100" />
              </li>
            ))}
          {datos?.items.map((p) => <Tarjetita key={p.id} producto={p} veStock={veStock} />)}
        </ul>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs text-zinc-600">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">Producto</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Estado</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Categoría</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Precio</th>
                {veStock && <th scope="col" className="px-4 py-2.5 text-right font-medium">Stock</th>}
                {!esProveedor && <th scope="col" className="px-4 py-2.5 font-medium">Distribuidora</th>}
                <th scope="col" className="w-8 px-2">
                  <span className="sr-only">Abrir</span>
                </th>
              </tr>
            </thead>
            <tbody className={`divide-y divide-zinc-100 ${consulta.isFetching && !consulta.isPending ? 'opacity-60' : ''}`}>
              {consulta.isPending &&
                Array.from({ length: 6 }, (_, i) => (
                  <tr key={i} aria-hidden="true">
                    <td className="px-4 py-3" colSpan={7}>
                      <div className="flex items-center gap-3">
                        <div className="size-10 animate-pulse rounded-lg bg-zinc-100" />
                        <div className="h-4 w-1/2 animate-pulse rounded bg-zinc-100" />
                      </div>
                    </td>
                  </tr>
                ))}
              {datos?.items.map((p) => (
                <Fila
                  key={p.id}
                  producto={p}
                  conProveedor={!esProveedor}
                  conSucursal={conSucursal}
                  veStock={veStock}
                  onAbrir={() => navigate(`/productos/${p.id}`)}
                />
              ))}
            </tbody>
          </table>
        </div>

        {datos && datos.total === 0 && (
          <div className="px-4 py-12 text-center">
            <p className="text-sm font-semibold text-zinc-900">Ningún producto coincide</p>
            <p className="mt-1 text-sm text-zinc-600">Prueba con otra palabra, otra pestaña o quita algún filtro.</p>
            <button type="button" onClick={() => f.limpiar()} className={`${claseBoton('secundario')} mt-3`}>
              Ver todos los productos
            </button>
          </div>
        )}

        {datos && <Paginacion pagina={f.pagina} porPagina={POR_PAGINA} total={datos.total} onCambiar={f.irAPagina} />}
      </Tarjeta>
    </>
  )
}

// Categoría: lista en árbol con buscador (puede haber muchas).
function FiltroCategoria({
  arbol,
  valor,
  resumen,
  onCambiar,
}: {
  arbol: ReturnType<typeof ordenarArbol>
  valor?: number
  resumen?: string
  onCambiar: (id: number | null) => void
}) {
  const [buscar, setBuscar] = useState('')
  const visibles = arbol.filter((n) => n.ruta.toLowerCase().includes(buscar.trim().toLowerCase()))
  return (
    <Desplegable etiqueta="Categoría" resumen={resumen} icono={<FolderTree className="size-4 text-zinc-500" aria-hidden="true" />} ancho="w-72">
      {(cerrar) => (
        <>
          {arbol.length > 8 && (
            <input
              type="search"
              value={buscar}
              onChange={(e) => setBuscar(e.target.value)}
              placeholder="Buscar categoría"
              aria-label="Buscar categoría"
              className="mb-1 w-full rounded-md border border-zinc-300 px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-tinta"
            />
          )}
          <div className="max-h-72 overflow-y-auto">
            {arbol.length === 0 && <p className="px-2 py-3 text-sm text-zinc-500">Todavía no hay categorías.</p>}
            {arbol.length > 0 && visibles.length === 0 && <p className="px-2 py-3 text-sm text-zinc-500">Ninguna categoría coincide.</p>}
            <Opciones
              opciones={visibles.map((n) => ({ valor: String(n.categoria.id), texto: n.nivel === 1 ? `› ${n.categoria.nombre}` : n.categoria.nombre }))}
              valor={valor ? String(valor) : ''}
              onCambiar={(v) => {
                onCambiar(Number(v))
                cerrar()
              }}
            />
          </div>
          <QuitarFiltro visible={!!valor} onQuitar={() => onCambiar(null)} />
        </>
      )}
    </Desplegable>
  )
}

function Fila({
  producto: p,
  conProveedor,
  conSucursal,
  veStock,
  onAbrir,
}: {
  producto: Producto
  conProveedor: boolean
  conSucursal: boolean
  veStock: boolean
  onAbrir: () => void
}) {
  const agotado = p.stock <= 0
  const bajo = !agotado && p.stock_minimo > 0 && p.stock <= p.stock_minimo
  return (
    <tr onClick={onAbrir} className="group cursor-pointer hover:bg-zinc-50">
      <td className="px-4 py-2.5">
        <div className="flex items-center gap-3">
          <Miniatura producto={p} />
          <div className="min-w-0">
            {/* El enlace hace la fila navegable con teclado y lector de pantalla. */}
            <Link to={`/productos/${p.id}`} onClick={(e) => e.stopPropagation()} className="line-clamp-1 font-medium text-zinc-900 hover:underline">
              {p.nombre}
            </Link>
            <p className="truncate text-xs text-zinc-500">
              {p.sku}
              {p.marca && ` · ${p.marca}`}
              {conSucursal && ` · ${p.sucursal_nombre}`}
            </p>
          </div>
        </div>
      </td>
      <td className="px-4 py-2.5">
        <EstadoInsignia estado={p.estado} />
      </td>
      <td className="max-w-48 truncate px-4 py-2.5 text-zinc-600">{p.categoria_nombre ?? <span className="text-zinc-400">Sin categoría</span>}</td>
      <td className="px-4 py-2.5 text-right whitespace-nowrap">
        {p.precio === null ? (
          <span className="text-zinc-500">A convenir</span>
        ) : (
          <>
            <span className="font-medium tabular-nums">{formatoCOP(p.precio)}</span>
            <span className="block text-xs text-zinc-500">{p.iva_pct > 0 ? `+ IVA ${p.iva_pct} %` : 'Sin IVA'}</span>
          </>
        )}
      </td>
      {veStock && (
        <td className="px-4 py-2.5 text-right whitespace-nowrap">
          {agotado ? (
            <Insignia tono="rojo">Agotado</Insignia>
          ) : (
            <>
              <span className={`tabular-nums ${bajo ? 'font-semibold text-amber-800' : ''}`}>{p.stock.toLocaleString('es-CO')}</span>
              <span className="block text-xs text-zinc-500">{bajo ? `Bajo (mín. ${p.stock_minimo})` : p.unidad_venta}</span>
            </>
          )}
        </td>
      )}
      {conProveedor && <td className="px-4 py-2.5 text-zinc-600">{p.proveedor_nombre}</td>}
      <td className="px-2 py-2.5">
        <ChevronRight className="size-4 text-zinc-400 group-hover:text-zinc-700" aria-hidden="true" />
      </td>
    </tr>
  )
}

function Miniatura({ producto: p, tamano = 'size-10' }: { producto: Producto; tamano?: string }) {
  const foto = urlArchivo(p.imagenes?.[0]?.url)
  return foto ? (
    <img src={foto} alt="" loading="lazy" className={`${tamano} shrink-0 rounded-lg bg-zinc-50 object-cover ring-1 ring-zinc-200`} />
  ) : (
    <span className={`flex ${tamano} shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-zinc-400`} aria-hidden="true">
      <Package className="size-5" />
    </span>
  )
}

function Tarjetita({ producto: p, veStock }: { producto: Producto; veStock: boolean }) {
  const agotado = p.stock <= 0
  const bajo = !agotado && p.stock_minimo > 0 && p.stock <= p.stock_minimo
  return (
    <li>
      <Link to={`/productos/${p.id}`} className="flex items-center gap-3 p-4 active:bg-zinc-50">
        <Miniatura producto={p} tamano="size-12" />
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 font-medium text-zinc-900">{p.nombre}</p>
          <p className="truncate text-xs text-zinc-500">
            {p.sku}
            {p.categoria_nombre && ` · ${p.categoria_nombre}`}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <EstadoInsignia estado={p.estado} />
            {veStock && agotado && <Insignia tono="rojo">Agotado</Insignia>}
            {veStock && bajo && <Insignia tono="amarillo">Stock bajo</Insignia>}
          </div>
        </div>
        <span className="shrink-0 text-right text-sm">
          <span className="block font-semibold tabular-nums">{p.precio === null ? 'A convenir' : formatoCOP(p.precio)}</span>
          {veStock && !agotado && <span className="text-xs text-zinc-500">{p.stock.toLocaleString('es-CO')} en stock</span>}
        </span>
      </Link>
    </li>
  )
}
