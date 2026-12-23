import { ArrowLeft, History } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { etiquetaMotivo, POR_PAGINA, useMovimientos, type MotivoMovimiento } from '@/features/stock/api'
import { useSucursalActual } from '@/features/sucursales/contexto'
import { formatoFechaHora } from '@/lib/fecha'
import { formatoCOP, formatoMiles } from '@/lib/formato'
import { Paginacion } from '@/components/ui/Paginacion'
import { FiltroOpcion } from '@/components/filtros/FiltroOpcion'
import { FiltroFechas } from '@/components/filtros/FiltroFechas'

export function MovimientosPage() {
  const { actual, sucursales } = useSucursalActual()
  const conSucursal = actual === null && sucursales.length > 1
  const [params, setParams] = useSearchParams()
  const motivo = (params.get('motivo') as MotivoMovimiento | null) ?? undefined
  const desde = params.get('desde') ?? ''
  const hasta = params.get('hasta') ?? ''
  const pagina = Math.max(1, Number(params.get('pagina')) || 1)
  const productoId = Number(params.get('producto')) || undefined
  const consulta = useMovimientos({
    motivo,
    desde: desde || undefined,
    hasta: hasta || undefined,
    pagina,
    producto_id: productoId,
  })

  const datos = consulta.data
  const poner = (cambios: Record<string, string>) =>
    setParams((p) => {
      for (const [k, v] of Object.entries(cambios)) {
        if (v) p.set(k, v)
        else p.delete(k)
      }
      p.delete('pagina')
      return p
    })

  return (
    <>
      <Link to="/stock" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
        <ArrowLeft className="size-4" aria-hidden="true" /> Stock
      </Link>
      <PageHeader titulo="Movimientos de inventario" icono={History} />

      {consulta.isError && (
        <div className="mb-4">
          <Alerta tipo="error">{consulta.error.message}</Alerta>
        </div>
      )}

      <Tarjeta className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-zinc-100 p-3">
          <FiltroOpcion
            etiqueta="Tipo"
            titulo="Tipo de movimiento"
            valor={motivo ?? ''}
            onCambiar={(v) => poner({ motivo: v })}
            opciones={(Object.keys(etiquetaMotivo) as MotivoMovimiento[]).map((m) => ({ valor: m, texto: etiquetaMotivo[m] }))}
          />
          <FiltroFechas desde={desde} hasta={hasta} onCambiar={(d, h) => poner({ desde: d, hasta: h })} />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs text-zinc-600">
              <tr>
                <th className="px-4 py-2.5 font-medium">Fecha</th>
                <th className="px-4 py-2.5 font-medium">Producto</th>
                <th className="px-4 py-2.5 font-medium">Tipo</th>
                <th className="px-4 py-2.5 text-right font-medium">Delta</th>
                <th className="px-4 py-2.5 text-right font-medium">Quedaron</th>
                <th className="px-4 py-2.5 font-medium">Quién</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {datos?.items.map((m) => (
                <tr key={m.id}>
                  <td className="px-4 py-3 whitespace-nowrap text-zinc-600">{formatoFechaHora(m.creado_en)}</td>
                  <td className="px-4 py-3">
                    <Link to={`/productos/${m.producto_id}`} className="font-medium hover:underline">
                      {m.producto_nombre}
                    </Link>
                    <p className="text-xs text-zinc-500">
                      {m.sku}
                      {conSucursal && ` · ${m.sucursal_nombre}`}
                    </p>
                  </td>
                  <td className="px-4 py-3">{etiquetaMotivo[m.motivo]}</td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {m.cantidad > 0 ? '+' : ''}
                    {formatoMiles(m.cantidad)}
                    {m.costo_unitario != null && (
                      <span className="block text-xs text-zinc-500">{formatoCOP(m.costo_unitario)} c/u</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatoMiles(m.stock_resultante)}</td>
                  <td className="px-4 py-3 text-zinc-600">{m.usuario_nombre}</td>
                </tr>
              ))}
              {datos && datos.items.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-zinc-500">
                    No hay movimientos con ese filtro.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {datos && <Paginacion pagina={pagina} porPagina={POR_PAGINA} total={datos.total} onCambiar={(n) => setParams((p) => (p.set('pagina', String(n)), p))} />}
      </Tarjeta>
    </>
  )
}
