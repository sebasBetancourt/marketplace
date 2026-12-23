import { ArrowLeft, BarChart3, Download, Hash, TrendingUp, Wallet } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Metrica } from '@/components/Metrica'
import { EncabezadoTarjeta, Tarjeta } from '@/components/Tarjeta'
import { Paginacion } from '@/components/ui/Paginacion'
import { Alerta } from '@/components/ui/Alerta'
import { enlaceCSV, useInforme, useInformesDisponibles, type ClaveInforme, type ColumnaInforme, type FiltroInforme, type TablaInforme } from '@/features/informes/api'
import { rangos, textoAgrupar } from '@/features/informes/textos'
import { useSucursalActual } from '@/features/sucursales/contexto'
import { esErrorApi } from '@/lib/api/errores'
import { formatoCOP, formatoMiles } from '@/lib/formato'
import { claseBoton } from '@/components/ui/claseBoton'

const claves: ClaveInforme[] = ['ventas', 'recaudo', 'caja', 'egresos', 'movimientos', 'cartera', 'iva', 'rechazados']

// Un informe: filtros en la URL (para compartir el enlace), tablas y CSV.
export function InformePage() {
  const { clave: c } = useParams()
  const clave = claves.find((x) => x === c) ?? 'ventas'
  const [params, setParams] = useSearchParams()
  const { parametro: sucursal, actual } = useSucursalActual()
  const disponibles = useInformesDisponibles()
  const def = disponibles.data?.items.find((i) => i.clave === clave)
  const f: FiltroInforme = {
    desde: params.get('desde') || undefined,
    hasta: params.get('hasta') || undefined,
    agrupar: params.get('agrupar') || undefined,
    vista: (params.get('vista') as FiltroInforme['vista']) || undefined,
    pagina: Number(params.get('pagina')) || undefined,
    sucursal,
  }
  const consulta = useInforme(clave, f)
  const inf = consulta.data
  const poner = (cambios: Record<string, string | undefined>) =>
    setParams((p) => {
      for (const [k, v] of Object.entries(cambios)) {
        if (v) p.set(k, v)
        else p.delete(k)
      }
      if (!('pagina' in cambios)) p.delete('pagina')
      return p
    })
  const esCartera = clave === 'cartera'

  return (
    <div className="mx-auto max-w-6xl">
      <Link to="/informes" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
        <ArrowLeft className="size-4" aria-hidden="true" /> Informes
      </Link>
      <PageHeader
        titulo={inf?.titulo ?? def?.titulo ?? 'Informe'}
        icono={BarChart3}
        acciones={
          disponibles.data?.exportar &&
          inf && (
            <a
              href={enlaceCSV(clave, { ...f, desde: inf.desde, hasta: inf.hasta, agrupar: inf.agrupar || undefined, vista: (inf.vista || undefined) as FiltroInforme['vista'] })}
              className={claseBoton('secundario')}
            >
              <Download className="size-4" aria-hidden="true" /> Exportar CSV
            </a>
          )
        }
      />
      <Tarjeta className="mb-4 flex flex-col gap-3 p-4 text-sm">
        <div className="flex flex-wrap items-end gap-3">
          {!esCartera && (
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-zinc-700">Desde</span>
              <input type="date" value={inf?.desde ?? f.desde ?? ''} onChange={(e) => poner({ desde: e.target.value })} className="rounded-md border border-zinc-300 px-2 py-1.5" />
            </label>
          )}
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-zinc-700">{esCartera ? 'Fecha de corte' : 'Hasta'}</span>
            <input type="date" value={inf?.hasta ?? f.hasta ?? ''} onChange={(e) => poner({ hasta: e.target.value })} className="rounded-md border border-zinc-300 px-2 py-1.5" />
          </label>
          {!esCartera && (
            <div className="flex flex-wrap gap-1">
              {rangos().map((r) => (
                <button
                  key={r.clave}
                  onClick={() => poner({ desde: r.desde, hasta: r.hasta })}
                  className={`rounded-full border px-3 py-1 text-xs ${inf?.desde === r.desde && inf?.hasta === r.hasta ? 'border-tinta bg-tinta text-white' : 'border-zinc-300 bg-white hover:bg-zinc-50'}`}
                >
                  {r.texto}
                </button>
              ))}
            </div>
          )}
          {def && def.vistas.length > 1 && (
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-zinc-700">Vista</span>
              <select value={inf?.vista ?? f.vista ?? ''} onChange={(e) => poner({ vista: e.target.value })} className="rounded-md border border-zinc-300 px-2 py-1.5">
                {def.vistas.map((v) => (
                  <option key={v} value={v}>
                    {v === 'comercial' ? 'Comercial (lo vendido)' : 'Fiscal (lo reportado a la DIAN)'}
                  </option>
                ))}
              </select>
            </label>
          )}
          {def && def.agrupar.length > 0 && (
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-zinc-700">Agrupar</span>
              <select value={inf?.agrupar ?? f.agrupar ?? ''} onChange={(e) => poner({ agrupar: e.target.value })} className="rounded-md border border-zinc-300 px-2 py-1.5">
                {def.agrupar.map((a) => (
                  <option key={a} value={a}>
                    {textoAgrupar[a] ?? a}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <p className="text-xs text-zinc-500">
          {actual ? `Sucursal ${actual.nombre}` : 'Todas tus sucursales'} (cámbiala en el selector de arriba). Máximo 366 días.
        </p>
      </Tarjeta>
      {consulta.isError &&
        (esErrorApi(consulta.error, 403) ? (
          <EstadoVacio icono={BarChart3} titulo="Sin acceso a este informe" descripcion={consulta.error.message} />
        ) : (
          <Alerta tipo="error">{consulta.error.message}</Alerta>
        ))}
      {!inf && !consulta.isError && <div className="h-64 animate-pulse rounded-xl bg-white" aria-label="Cargando" />}
      {inf && (
        <div className={`flex flex-col gap-4 ${consulta.isPlaceholderData ? 'opacity-60' : ''}`}>
          {inf.notas.map((n) => (
            <p key={n} className="text-sm text-zinc-600">
              {n}
            </p>
          ))}
          <Metricas t={inf.tablas[0]} />
          {inf.tablas.map((t) => (
            <Tabla key={t.titulo} t={t} onPagina={(p) => poner({ pagina: String(p) })} />
          ))}
        </div>
      )}
    </div>
  )
}

function valor(c: ColumnaInforme, v: string | number | undefined) {
  if (v === undefined || v === null || v === '') return c.tipo === 'pesos' || c.tipo === 'numero' ? '—' : ''
  if (c.tipo === 'pesos') return typeof v === 'number' && v < 0 ? `−${formatoCOP(-v)}` : formatoCOP(Number(v))
  if (c.tipo === 'numero') return formatoMiles(Number(v))
  return String(v)
}

const numerica = (c: ColumnaInforme) => c.tipo === 'pesos' || c.tipo === 'numero'

function Tabla({ t, onPagina }: { t: TablaInforme; onPagina: (p: number) => void }) {
  return (
    <Tarjeta className="overflow-hidden">
      <EncabezadoTarjeta
        titulo={t.titulo}
        detalle={t.total_filas > 0 ? `${t.total_filas.toLocaleString('es-CO')} ${t.total_filas === 1 ? 'fila' : 'filas'}` : undefined}
      />
      {t.filas.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-zinc-600">No hay datos en este rango.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs text-zinc-600">
              <tr>
                {t.columnas.map((c) => (
                  <th key={c.clave} className={`px-3 py-2 font-medium whitespace-nowrap ${numerica(c) ? 'text-right' : ''}`}>
                    {c.titulo}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {t.filas.map((f, i) => (
                <tr key={i}>
                  {t.columnas.map((c) => (
                    <td key={c.clave} className={`px-3 py-2 ${numerica(c) ? 'text-right tabular-nums whitespace-nowrap' : c.tipo === 'fecha' || c.tipo === 'hora' ? 'whitespace-nowrap' : ''}`}>
                      {valor(c, f[c.clave])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            {t.totales && (
              <tfoot className="border-t border-zinc-200 bg-zinc-50 font-semibold">
                <tr>
                  {t.columnas.map((c, i) => (
                    <td key={c.clave} className={`px-3 py-2 ${numerica(c) ? 'text-right tabular-nums whitespace-nowrap' : ''}`}>
                      {i === 0 ? 'Total' : t.totales && c.clave in t.totales ? valor(c, t.totales[c.clave]) : ''}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      <Paginacion pagina={t.pagina} porPagina={100} total={t.total_filas} onCambiar={onPagina} />
    </Tarjeta>
  )
}

// Primero lo que más se mira: el total, lo que queda y la base del IVA.
const preferidas = ['total', 'saldo', 'valor', 'neto', 'base', 'iva_19', 'cantidad', 'descuento']

// Las cifras clave del informe en tarjetas de métrica: los totales de la
// primera tabla (hasta cuatro). Agrupado por día, cada una lleva su gráfica.
function Metricas({ t }: { t?: TablaInforme }) {
  if (!t?.totales) return null
  const orden = (clave: string) => {
    const i = preferidas.indexOf(clave)
    return i === -1 ? preferidas.length : i
  }
  const columnas = t.columnas
    .filter((c) => numerica(c) && t.totales && c.clave in t.totales)
    .sort((a, b) => orden(a.clave) - orden(b.clave))
    .slice(0, 4)
  if (columnas.length === 0) return null
  const porDia = t.columnas[0]?.tipo === 'fecha' && t.filas.length > 1
  return (
    <div className={`grid gap-3 sm:grid-cols-2 ${columnas.length >= 3 ? 'lg:grid-cols-4' : ''}`}>
      {columnas.map((c, i) => (
        <Metrica
          key={c.clave}
          icono={c.tipo === 'numero' ? Hash : i === 0 ? TrendingUp : Wallet}
          titulo={c.titulo}
          valor={valor(c, t.totales![c.clave])}
          tono={i === 0 ? 'marca' : 'tinta'}
          serie={porDia ? t.filas.map((f) => Number(f[c.clave]) || 0) : undefined}
          pie={porDia && i === 0 ? `${t.filas.length} días con movimiento` : undefined}
        />
      ))}
    </div>
  )
}
