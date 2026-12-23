import { FileText, Plus, TriangleAlert } from 'lucide-react'
import { Link } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Insignia } from '@/components/ui/Insignia'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import { useDocumentos, type EstadoDocumento, type TipoDocumento } from '@/features/facturacion/api'
import { textoEstado, textoTipo } from '@/features/facturacion/textos'
import { formatoFechaHora } from '@/lib/fecha'
import { formatoCOP } from '@/lib/formato'
import { claseBoton } from '@/components/ui/claseBoton'
import { Paginacion } from '@/components/ui/Paginacion'
import { BarraFiltros } from '@/components/filtros/BarraFiltros'
import { FiltroFechas } from '@/components/filtros/FiltroFechas'
import { FiltroOpcion } from '@/components/filtros/FiltroOpcion'
import { textoRango } from '@/lib/textoRango'
import { useFiltrosUrl } from '@/lib/useFiltrosUrl'

const pestanas: { valor?: EstadoDocumento; texto: string }[] = [
  { texto: 'Todos' },
  { valor: 'validada', texto: 'Validadas' },
  { valor: 'enviando', texto: 'Enviando' },
  { valor: 'rechazada', texto: 'Rechazadas' },
]

const tipos = [
  { valor: 'factura', texto: 'Facturas' },
  { valor: 'nota_credito', texto: 'Notas crédito' },
  { valor: 'nota_debito', texto: 'Notas débito' },
  { valor: 'documento_soporte', texto: 'Documentos soporte' },
  { valor: 'nota_ajuste', texto: 'Notas de ajuste' },
]

const ambientes = [
  { valor: 'produccion', texto: 'Reales (DIAN)' },
  { valor: 'sandbox', texto: 'De prueba' },
]

// Facturación (docs/plan-fase6-7-facturacion.md): facturas y notas por estado.
export function FacturacionPage() {
  const usuario = useUsuario()
  const f = useFiltrosUrl()
  const estado = pestanas.find((p) => p.valor === f.valor('estado'))?.valor
  const tipo = (f.valor('tipo') || undefined) as TipoDocumento | undefined
  const ambiente = (f.valor('ambiente') || undefined) as 'produccion' | 'sandbox' | undefined
  const desde = f.valor('desde')
  const hasta = f.valor('hasta')
  const consulta = useDocumentos({ estado, tipo, q: f.q, pagina: f.pagina, ambiente, desde: desde || undefined, hasta: hasta || undefined })
  const d = consulta.data

  const activos = [
    tipo && { clave: 'tipo', texto: tipos.find((x) => x.valor === tipo)?.texto ?? tipo, onQuitar: () => f.poner({ tipo: null }) },
    ambiente && { clave: 'ambiente', texto: `Ambiente: ${ambientes.find((x) => x.valor === ambiente)!.texto}`, onQuitar: () => f.poner({ ambiente: null }) },
    (desde || hasta) && { clave: 'fecha', texto: `Fecha: ${textoRango(desde, hasta)}`, onQuitar: () => f.poner({ desde: null, hasta: null }) },
    f.q && { clave: 'q', texto: `“${f.q}”`, onQuitar: () => f.setTexto('') },
  ].filter(Boolean) as { clave: string; texto: string; onQuitar: () => void }[]

  return (
    <>
      <PageHeader
        titulo="Facturación"
        icono={FileText}
        acciones={
          gestionaEnCuenta(usuario, 'facturacion:gestionar') && (
            <Link
              to="/facturacion/nueva"
              className={claseBoton('primario')}
            >
              <Plus className="size-4" aria-hidden="true" /> Nueva factura
            </Link>
          )
        }
      />
      {consulta.isError && <Alerta tipo="error">No pudimos cargar la facturación. {consulta.error.message}</Alerta>}
      <Tarjeta>
        <nav className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-zinc-100 px-3 pt-2 [scrollbar-width:none]" aria-label="Filtrar por estado">
          {pestanas.map((p) => (
            <button
              key={p.texto}
              onClick={() => f.poner({ estado: p.valor })}
              aria-current={p.valor === estado ? 'page' : undefined}
              className={`-mb-px shrink-0 rounded-t-md border-b-2 px-3 py-2 text-sm ${
                p.valor === estado ? 'border-tinta font-semibold text-zinc-900' : 'border-transparent text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {p.texto}
            </button>
          ))}
        </nav>
        <BarraFiltros
          texto={f.texto}
          onTexto={f.setTexto}
          placeholder="Buscar por número o cliente"
          filtros={
            <>
              <FiltroOpcion etiqueta="Tipo" titulo="Tipo de documento" valor={tipo ?? ''} onCambiar={(v) => f.poner({ tipo: v })} opciones={tipos} />
              <FiltroFechas desde={desde} hasta={hasta} onCambiar={(a, b) => f.poner({ desde: a, hasta: b })} />
              <FiltroOpcion etiqueta="Ambiente" valor={ambiente ?? ''} onCambiar={(v) => f.poner({ ambiente: v })} opciones={ambientes} />
            </>
          }
          activos={activos}
          onLimpiar={() => f.limpiar(['estado'])}
        />
        {!d ? (
          <div className="h-40 animate-pulse" aria-label="Cargando" />
        ) : d.filas.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <p className="text-sm font-semibold text-zinc-900">Ningún documento coincide</p>
            <p className="mt-1 text-sm text-zinc-600">Prueba con otra pestaña o quita algún filtro.</p>
            <button type="button" onClick={() => f.limpiar()} className={`${claseBoton('secundario')} mt-3`}>
              Ver todos los documentos
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-zinc-100">
            {d.filas.map((f) => (
              <li key={f.id}>
                <Link to={`/facturacion/${f.id}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-zinc-50">
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2 font-medium">
                      {textoTipo[f.tipo]} {f.numero ?? ''}
                      {f.ambiente === 'sandbox' && <Insignia tono="amarillo">Prueba</Insignia>}
                      {f.aviso_devolucion && (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800">
                          <TriangleAlert className="size-3.5" aria-hidden="true" /> Devolución sin nota crédito
                        </span>
                      )}
                    </span>
                    <span className="block truncate text-xs text-zinc-500">
                      {f.cliente} · {formatoFechaHora(f.creado_en)}
                      {f.factura_numero && ` · sobre ${f.factura_numero}`}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <Insignia tono={textoEstado[f.estado].tono}>{textoEstado[f.estado].texto}</Insignia>
                    <span className="w-28 text-right tabular-nums">{formatoCOP(f.total)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {d && <Paginacion pagina={f.pagina} porPagina={50} total={d.total} onCambiar={f.irAPagina} />}
      </Tarjeta>
    </>
  )
}
