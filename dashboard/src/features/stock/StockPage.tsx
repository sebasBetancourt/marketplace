import { useEffect, useState, type FormEvent } from 'react'
import { Boxes, Search, Upload, X } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { Insignia } from '@/components/ui/Insignia'
import { Selector } from '@/components/ui/Selector'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import { useSucursalActual } from '@/features/sucursales/contexto'
import {
  POR_PAGINA,
  etiquetaTipo,
  useFijarMinimo,
  useInventario,
  useRegistrarMovimiento,
  type EstadoInventario,
  type FilaInventario,
  type TipoMovimiento,
} from '@/features/stock/api'
import { esErrorApi } from '@/lib/api/errores'
import { formatoCOP, formatoMiles } from '@/lib/formato'

const pestanas: { valor: EstadoInventario | undefined; texto: string }[] = [
  { valor: undefined, texto: 'Todos' },
  { valor: 'bajo', texto: 'Stock bajo' },
  { valor: 'agotado', texto: 'Agotados' },
]

function tonoEstado(e: EstadoInventario) {
  if (e === 'agotado') return 'rojo' as const
  if (e === 'bajo') return 'amarillo' as const
  return 'verde' as const
}

export function StockPage() {
  const usuario = useUsuario()
  const puedeAjustar = gestionaEnCuenta(usuario, 'stock:ajustar')
  const { actual, sucursales } = useSucursalActual()
  const conSucursal = usuario.proveedor_id !== null && actual === null && sucursales.length > 1
  const [params, setParams] = useSearchParams()
  const estado = (params.get('estado') as EstadoInventario | null) ?? undefined
  const q = params.get('q') ?? ''
  const pagina = Math.max(1, Number(params.get('pagina')) || 1)
  const [texto, setTexto] = useState(q)
  const [moviendo, setMoviendo] = useState<FilaInventario | null>(null)

  useEffect(() => {
    const t = setTimeout(() => {
      if (texto.trim() === q) return
      setParams(
        (p) => {
          if (texto.trim()) p.set('q', texto.trim())
          else p.delete('q')
          p.delete('pagina')
          return p
        },
        { replace: true },
      )
    }, 300)
    return () => clearTimeout(t)
  }, [texto, q, setParams])

  const consulta = useInventario({ q, estado, pagina })
  const datos = consulta.data
  const resumen = datos?.resumen
  const sinFiltros = !q && !estado

  const acciones = (
    <div className="flex flex-wrap items-center gap-2">
      <Link
        to="/stock/movimientos"
        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm font-medium text-zinc-800 shadow-xs hover:bg-zinc-50"
      >
        Historial
      </Link>
      {puedeAjustar && (
        <Link
          to="/stock/importar"
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm font-medium text-zinc-800 shadow-xs hover:bg-zinc-50"
        >
          <Upload className="size-4" aria-hidden="true" /> Importar CSV
        </Link>
      )}
    </div>
  )

  if (datos && datos.total === 0 && sinFiltros && pagina === 1) {
    return (
      <>
        <PageHeader titulo="Stock" icono={Boxes} acciones={acciones} />
        <EstadoVacio
          icono={Boxes}
          titulo="Todavía no hay productos en inventario"
          descripcion="Cuando agregues productos, aquí ves el stock, el mínimo y el valor. Las ferreterías nunca ven estos números."
        />
      </>
    )
  }

  const desde = datos ? (datos.pagina - 1) * datos.por_pagina + 1 : 0
  const hasta = datos ? Math.min(datos.pagina * datos.por_pagina, datos.total) : 0
  const totalPaginas = datos ? Math.max(1, Math.ceil(datos.total / POR_PAGINA)) : 1

  return (
    <>
      <PageHeader titulo="Stock" icono={Boxes} acciones={acciones} />

      {consulta.isError && (
        <div className="mb-4">
          <Alerta tipo="error">No pudimos cargar el inventario. {consulta.error.message}</Alerta>
        </div>
      )}

      {resumen && (
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <Tarjeta className="p-4">
            <p className="text-xs text-zinc-500">Valor del inventario</p>
            <p className="mt-1 text-lg font-semibold tabular-nums">{formatoCOP(resumen.valor)}</p>
          </Tarjeta>
          <Tarjeta className="p-4">
            <p className="text-xs text-zinc-500">Stock bajo</p>
            <p className="mt-1 text-lg font-semibold tabular-nums">{resumen.bajos}</p>
          </Tarjeta>
          <Tarjeta className="p-4">
            <p className="text-xs text-zinc-500">Agotados</p>
            <p className="mt-1 text-lg font-semibold tabular-nums">{resumen.agotados}</p>
          </Tarjeta>
        </div>
      )}

      <Tarjeta className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-zinc-200 px-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
          <nav className="-mb-px flex gap-1 overflow-x-auto" aria-label="Filtrar inventario">
            {pestanas.map((p) => {
              const activa = p.valor === estado
              return (
                <button
                  key={p.texto}
                  onClick={() =>
                    setParams((sp) => {
                      if (p.valor) sp.set('estado', p.valor)
                      else sp.delete('estado')
                      sp.delete('pagina')
                      return sp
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
          <label className="mb-2 flex items-center gap-2 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm focus-within:border-marca-texto focus-within:ring-2 focus-within:ring-marca/50 sm:w-72">
            <Search className="size-4 text-zinc-500" aria-hidden="true" />
            <input
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Buscar por nombre o SKU"
              aria-label="Buscar en inventario"
              className="w-full bg-transparent outline-none"
            />
          </label>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs text-zinc-600">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Producto
                </th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">
                  Stock
                </th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">
                  Mínimo
                </th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">
                  Costo promedio
                </th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">
                  Valor
                </th>
                {puedeAjustar && <th scope="col" className="px-4 py-2.5 font-medium" />}
              </tr>
            </thead>
            <tbody className={`divide-y divide-zinc-100 ${consulta.isFetching ? 'opacity-60' : ''}`}>
              {consulta.isPending &&
                Array.from({ length: 5 }, (_, i) => (
                  <tr key={i} aria-hidden="true">
                    <td className="px-4 py-3" colSpan={6}>
                      <div className="h-4 w-2/3 animate-pulse rounded bg-zinc-100" />
                    </td>
                  </tr>
                ))}
              {datos?.items.map((f) => (
                <tr key={f.id}>
                  <td className="px-4 py-3">
                    <Link to={`/productos/${f.id}`} className="font-medium text-zinc-900 hover:underline">
                      {f.nombre}
                    </Link>
                    <p className="text-xs text-zinc-500">
                      {f.sku}
                      {usuario.proveedor_id === null && ` · ${f.proveedor_nombre}`}
                      {conSucursal && ` · ${f.sucursal_nombre}`}
                    </p>
                    <Insignia tono={tonoEstado(f.estado)}>
                      {f.estado === 'ok' ? 'OK' : f.estado === 'bajo' ? 'Bajo' : 'Agotado'}
                    </Insignia>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatoMiles(f.stock)}</td>
                  <td className="px-4 py-3 text-right">
                    {puedeAjustar ? (
                      <MinimoInline key={`${f.id}-${f.stock_minimo}`} fila={f} />
                    ) : (
                      <span className="tabular-nums">{f.stock_minimo}</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {f.costo_promedio != null ? formatoCOP(f.costo_promedio) : '—'}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatoCOP(f.valor)}</td>
                  {puedeAjustar && (
                    <td className="px-4 py-3 text-right">
                      <Boton variante="secundario" className="whitespace-nowrap" onClick={() => setMoviendo(f)}>
                        Registrar movimiento
                      </Boton>
                    </td>
                  )}
                </tr>
              ))}
              {datos && datos.items.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-zinc-500">
                    No hay productos con ese filtro.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {datos && datos.total > 0 && (
          <div className="flex items-center justify-between border-t border-zinc-200 px-4 py-2.5 text-xs text-zinc-600">
            <span>
              {desde}–{hasta} de {datos.total}
            </span>
            {totalPaginas > 1 && (
              <div className="flex gap-2">
                <button
                  disabled={pagina <= 1}
                  onClick={() =>
                    setParams((p) => {
                      p.set('pagina', String(pagina - 1))
                      return p
                    })
                  }
                  className="disabled:opacity-40"
                >
                  Anterior
                </button>
                <button
                  disabled={pagina >= totalPaginas}
                  onClick={() =>
                    setParams((p) => {
                      p.set('pagina', String(pagina + 1))
                      return p
                    })
                  }
                  className="disabled:opacity-40"
                >
                  Siguiente
                </button>
              </div>
            )}
          </div>
        )}
      </Tarjeta>

      {moviendo && <PanelMovimiento fila={moviendo} onCerrar={() => setMoviendo(null)} />}
    </>
  )
}

function MinimoInline({ fila }: { fila: FilaInventario }) {
  const fijar = useFijarMinimo()
  const [valor, setValor] = useState(String(fila.stock_minimo))

  function guardar() {
    const n = Number(valor)
    if (!Number.isFinite(n) || n < 0 || n === fila.stock_minimo) return
    fijar.mutate({ id: fila.id, stock_minimo: n })
  }

  return (
    <input
      className="w-20 rounded-md border border-zinc-300 px-2 py-1 text-right text-sm tabular-nums"
      inputMode="numeric"
      value={valor}
      aria-label={`Stock mínimo de ${fila.nombre}`}
      onChange={(e) => setValor(e.target.value.replace(/\D/g, '').slice(0, 9))}
      onBlur={guardar}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
      }}
    />
  )
}

function PanelMovimiento({ fila, onCerrar }: { fila: FilaInventario; onCerrar: () => void }) {
  const registrar = useRegistrarMovimiento()
  const [tipo, setTipo] = useState<TipoMovimiento>('entrada')
  const [cantidad, setCantidad] = useState('')
  const [costo, setCosto] = useState('')
  const [nota, setNota] = useState('')
  const [error, setError] = useState<string | null>(null)
  const n = Number(cantidad) || 0
  let quedaran = fila.stock
  if (tipo === 'conteo') quedaran = n
  else if (tipo === 'entrada' || tipo === 'devolucion') quedaran = fila.stock + n
  else quedaran = fila.stock - n

  function enviar(e: FormEvent) {
    e.preventDefault()
    setError(null)
    registrar.mutate(
      {
        producto_id: fila.id,
        tipo,
        cantidad: n,
        costo_unitario: tipo === 'entrada' && costo ? Number(costo) : undefined,
        nota: nota || undefined,
      },
      {
        onSuccess: () => onCerrar(),
        onError: (err) => setError(esErrorApi(err) ? err.message : err.message),
      },
    )
  }

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <button type="button" className="flex-1 bg-black/30" aria-label="Cerrar" onClick={onCerrar} />
      <aside className="flex h-full w-full max-w-md flex-col overflow-y-auto bg-white p-5 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Registrar movimiento</h2>
            <p className="text-sm text-zinc-600">
              {fila.nombre} · hay {formatoMiles(fila.stock)} {fila.unidad_venta}
            </p>
          </div>
          <button type="button" onClick={onCerrar} className="rounded-md p-1 text-zinc-500 hover:bg-zinc-100">
            <X className="size-4" />
          </button>
        </div>
        <form onSubmit={enviar} className="flex flex-col gap-4">
          {error && <Alerta tipo="error">{error}</Alerta>}
          <Selector etiqueta="Tipo" value={tipo} onChange={(e) => setTipo(e.target.value as TipoMovimiento)}>
            {(Object.keys(etiquetaTipo) as TipoMovimiento[])
              .filter((t) => t !== 'salida_pedido')
              .map((t) => (
                <option key={t} value={t}>
                  {etiquetaTipo[t]}
                </option>
              ))}
          </Selector>
          <Campo
            etiqueta={tipo === 'conteo' ? 'Cantidad contada' : 'Cantidad'}
            inputMode="numeric"
            value={cantidad}
            onChange={(e) => setCantidad(e.target.value.replace(/\D/g, '').slice(0, 9))}
            required
          />
          {tipo === 'entrada' && (
            <Campo
              etiqueta="Costo unitario (opcional)"
              inputMode="numeric"
              value={costo ? formatoMiles(Number(costo)) : ''}
              onChange={(e) => setCosto(e.target.value.replace(/\D/g, '').slice(0, 13))}
              ayuda="En pesos, para el valor del inventario y el margen."
            />
          )}
          <Campo etiqueta="Nota" value={nota} onChange={(e) => setNota(e.target.value)} maxLength={500} />
          <p className="rounded-md bg-zinc-50 px-3 py-2 text-sm text-zinc-700">
            Quedarán <strong className="tabular-nums">{formatoMiles(quedaran)}</strong> {fila.unidad_venta}.
          </p>
          <Boton type="submit" cargando={registrar.isPending} disabled={!cantidad}>
            Guardar
          </Boton>
        </form>
      </aside>
    </div>
  )
}
