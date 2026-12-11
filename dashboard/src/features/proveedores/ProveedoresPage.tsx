import { useEffect, useState } from 'react'
import { Search, Store } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Insignia } from '@/components/ui/Insignia'
import { POR_PAGINA, useProveedores, type EstadoProveedor, type ProveedorFila } from '@/features/proveedores/api'
import { estadosProveedor, visibilidades } from '@/features/proveedores/visibilidad'

const pestanas: { valor: EstadoProveedor | undefined; texto: string }[] = [
  { valor: undefined, texto: 'Todas' },
  { valor: 'verificado', texto: 'Activas' },
  { valor: 'suspendido', texto: 'Suspendidas' },
]

export function ProveedoresPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const estado = (params.get('estado') as EstadoProveedor | null) ?? undefined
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

  const consulta = useProveedores({ q, estado, pagina })
  const datos = consulta.data

  function cambiarEstado(e: EstadoProveedor | undefined) {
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
        <PageHeader titulo="Proveedores" icono={Store} />
        <EstadoVacio
          icono={Store}
          titulo="Todavía no hay distribuidoras"
          descripcion="Las distribuidoras se registran desde la tienda en “¿Eres proveedor?”. Cuando lo hagan, las verás aquí."
        />
      </>
    )
  }

  const desde = datos ? (datos.pagina - 1) * datos.por_pagina + 1 : 0
  const hasta = datos ? Math.min(datos.pagina * datos.por_pagina, datos.total) : 0
  const totalPaginas = datos ? Math.max(1, Math.ceil(datos.total / POR_PAGINA)) : 1

  return (
    <>
      <PageHeader titulo="Proveedores" icono={Store} />

      {consulta.isError && (
        <div className="mb-4">
          <Alerta tipo="error">No pudimos cargar las distribuidoras. {consulta.error.message}</Alerta>
        </div>
      )}

      <Tarjeta className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-zinc-200 px-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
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
                    <span className="rounded-full bg-zinc-100 px-1.5 text-xs tabular-nums text-zinc-700">{cantidad}</span>
                  )}
                </button>
              )
            })}
          </nav>
          <label className="mb-2 flex items-center gap-2 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm focus-within:border-marca-texto focus-within:ring-2 focus-within:ring-marca/50 sm:w-72">
            <Search className="size-4 text-zinc-500" aria-hidden="true" />
            <input
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Buscar por nombre, NIT o ciudad"
              aria-label="Buscar distribuidoras"
              className="w-full bg-transparent outline-none"
            />
          </label>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs text-zinc-600">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">Distribuidora</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Estado</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Precios visibles para</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Productos</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Pedidos</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Usuarios</th>
              </tr>
            </thead>
            <tbody className={`divide-y divide-zinc-100 ${consulta.isFetching && !consulta.isPending ? 'opacity-60' : ''}`}>
              {consulta.isPending &&
                Array.from({ length: 5 }, (_, i) => (
                  <tr key={i} aria-hidden="true">
                    <td className="px-4 py-3" colSpan={6}>
                      <div className="h-4 w-2/3 animate-pulse rounded bg-zinc-100" />
                    </td>
                  </tr>
                ))}
              {datos?.items.map((p) => (
                <Fila key={p.id} proveedor={p} onAbrir={() => navigate(`/proveedores/${p.id}`)} />
              ))}
            </tbody>
          </table>
        </div>

        {datos && datos.total === 0 && (
          <div className="px-4 py-12 text-center">
            <p className="text-sm font-medium">Ninguna distribuidora coincide con la búsqueda</p>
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

function Fila({ proveedor: p, onAbrir }: { proveedor: ProveedorFila; onAbrir: () => void }) {
  const estado = estadosProveedor[p.estado]
  return (
    <tr onClick={onAbrir} className="cursor-pointer hover:bg-zinc-50">
      <td className="px-4 py-3">
        <Link to={`/proveedores/${p.id}`} onClick={(e) => e.stopPropagation()} className="font-medium text-zinc-900 hover:underline">
          {p.nombre}
        </Link>
        <p className="text-xs text-zinc-500">{p.ciudad}</p>
      </td>
      <td className="px-4 py-3">
        <Insignia tono={estado.tono}>{estado.texto}</Insignia>
      </td>
      <td className="px-4 py-3 text-zinc-700">{visibilidades[p.visibilidad_precios].texto}</td>
      <td className="px-4 py-3 text-right tabular-nums">{p.productos_activos}</td>
      <td className="px-4 py-3 text-right tabular-nums">{p.pedidos}</td>
      <td className="px-4 py-3 text-right tabular-nums">{p.usuarios}</td>
    </tr>
  )
}
