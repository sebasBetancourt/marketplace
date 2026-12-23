import { useEffect, useState } from 'react'
import { FileText, Plus, Search, TriangleAlert } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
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

const pestanas: { valor?: EstadoDocumento; texto: string }[] = [
  { texto: 'Todos' },
  { valor: 'validada', texto: 'Validadas' },
  { valor: 'enviando', texto: 'Enviando' },
  { valor: 'rechazada', texto: 'Rechazadas' },
]

// Facturación (docs/plan-fase6-7-facturacion.md): facturas y notas por estado.
export function FacturacionPage() {
  const usuario = useUsuario()
  const [params, setParams] = useSearchParams()
  const estado = pestanas.find((p) => p.valor === params.get('estado'))?.valor
  const tipo = (params.get('tipo') || undefined) as TipoDocumento | undefined
  const q = params.get('q') ?? ''
  const pagina = Number(params.get('pagina')) || 1
  const [texto, setTexto] = useState(q)
  const consulta = useDocumentos({ estado, tipo, q, pagina })
  const d = consulta.data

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

  const poner = (clave: string, valor?: string) =>
    setParams((p) => {
      if (valor) p.set(clave, valor)
      else p.delete(clave)
      p.delete('pagina')
      return p
    })

  return (
    <>
      <PageHeader
        titulo="Facturación"
        icono={FileText}
        acciones={
          gestionaEnCuenta(usuario, 'facturacion:gestionar') && (
            <Link
              to="/facturacion/nueva"
              className="inline-flex items-center gap-1.5 rounded-lg bg-tinta px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-tinta-hover"
            >
              <Plus className="size-4" aria-hidden="true" /> Nueva factura
            </Link>
          )
        }
      />
      {consulta.isError && <Alerta tipo="error">No pudimos cargar la facturación. {consulta.error.message}</Alerta>}
      <Tarjeta className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-zinc-200 px-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
          <nav className="-mb-px flex gap-1 overflow-x-auto" aria-label="Filtrar por estado">
            {pestanas.map((p) => (
              <button
                key={p.texto}
                onClick={() => poner('estado', p.valor)}
                aria-current={p.valor === estado ? 'page' : undefined}
                className={`shrink-0 rounded-t-md border-b-2 px-3 py-2 text-sm ${
                  p.valor === estado ? 'border-tinta font-semibold text-zinc-900' : 'border-transparent text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {p.texto}
              </button>
            ))}
          </nav>
          <div className="mb-2 flex gap-2">
            <select
              value={tipo ?? ''}
              onChange={(e) => poner('tipo', e.target.value)}
              aria-label="Tipo de documento"
              className="rounded-lg border border-zinc-300 px-2 py-1.5 text-sm"
            >
              <option value="">Facturas y notas</option>
              <option value="factura">Facturas</option>
              <option value="nota_credito">Notas crédito</option>
              <option value="nota_debito">Notas débito</option>
              <option value="documento_soporte">Documentos soporte</option>
              <option value="nota_ajuste">Notas de ajuste</option>
            </select>
            <label className="flex items-center gap-2 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm focus-within:border-marca-texto focus-within:ring-2 focus-within:ring-marca/50 sm:w-60">
              <Search className="size-4 text-zinc-500" aria-hidden="true" />
              <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Número o cliente" aria-label="Buscar" className="w-full bg-transparent outline-none" />
            </label>
          </div>
        </div>
        {!d ? (
          <div className="h-40 animate-pulse" aria-label="Cargando" />
        ) : d.filas.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-zinc-600">No hay documentos con estos filtros.</p>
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
        {d && d.total > 50 && (
          <div className="flex justify-between border-t border-zinc-200 px-4 py-2 text-sm">
            <button disabled={pagina <= 1} onClick={() => setParams((p) => (p.set('pagina', String(pagina - 1)), p))} className="disabled:opacity-40">
              Anteriores
            </button>
            <button disabled={pagina * 50 >= d.total} onClick={() => setParams((p) => (p.set('pagina', String(pagina + 1)), p))} className="disabled:opacity-40">
              Siguientes
            </button>
          </div>
        )}
      </Tarjeta>
    </>
  )
}
