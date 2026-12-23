import { useEffect, useState } from 'react'
import { Plus, Search, ShoppingBag, UserPlus } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Insignia } from '@/components/ui/Insignia'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import { formatoDia } from '@/features/cartera/textos'
import { useCompras, useTerceros, type SoporteCompra } from '@/features/compras/api'
import { textoSoporte } from '@/features/compras/textos'
import { textoEstado } from '@/features/facturacion/textos'
import { formatoCOP } from '@/lib/formato'

const botonPrincipal = 'inline-flex items-center gap-1.5 rounded-lg bg-tinta px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-tinta-hover'

// Compras (docs/plan-fase8-9-compras-informes.md): con factura del proveedor o
// con documento soporte, y los terceros a quienes se les compra.
export function ComprasPage() {
  const usuario = useUsuario()
  const gestiona = gestionaEnCuenta(usuario, 'compras:gestionar')
  const [params, setParams] = useSearchParams()
  const vista = params.get('vista') === 'terceros' ? 'terceros' : 'compras'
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
        titulo="Compras"
        icono={ShoppingBag}
        acciones={
          gestiona &&
          (vista === 'compras' ? (
            <Link to="/compras/nueva" className={botonPrincipal}>
              <Plus className="size-4" aria-hidden="true" /> Registrar compra
            </Link>
          ) : (
            <Link to="/compras/terceros/nuevo" className={botonPrincipal}>
              <UserPlus className="size-4" aria-hidden="true" /> Agregar tercero
            </Link>
          ))
        }
      />
      <nav className="mb-3 flex gap-1" aria-label="Compras o terceros">
        {(
          [
            ['compras', 'Compras'],
            ['terceros', 'Terceros'],
          ] as const
        ).map(([v, t]) => (
          <button
            key={v}
            onClick={() => setParams(v === 'compras' ? {} : { vista: v })}
            aria-current={vista === v ? 'page' : undefined}
            className={`rounded-lg px-3 py-1.5 text-sm ${vista === v ? 'bg-tinta font-semibold text-white' : 'bg-white text-zinc-700 shadow-xs hover:bg-zinc-50'}`}
          >
            {t}
          </button>
        ))}
      </nav>
      {vista === 'compras' ? <ListaCompras params={params} poner={poner} /> : <ListaTerceros />}
    </>
  )
}

function useBusqueda(inicial: string, alCambiar: (q: string) => void) {
  const [texto, setTexto] = useState(inicial)
  useEffect(() => {
    const t = setTimeout(() => {
      if (texto.trim() !== inicial) alCambiar(texto.trim())
    }, 300)
    return () => clearTimeout(t)
  }, [texto, inicial, alCambiar])
  return [texto, setTexto] as const
}

function ListaCompras({ params, poner }: { params: URLSearchParams; poner: (clave: string, valor?: string) => void }) {
  const soporte = (params.get('soporte') || undefined) as SoporteCompra | undefined
  const q = params.get('q') ?? ''
  const pagina = Number(params.get('pagina')) || 1
  const [texto, setTexto] = useBusqueda(q, (v) => poner('q', v || undefined))
  const consulta = useCompras({ soporte, q, pagina })
  const d = consulta.data

  return (
    <Tarjeta className="overflow-hidden">
      <div className="flex flex-col gap-2 border-b border-zinc-200 p-3 sm:flex-row sm:justify-end">
        <select value={soporte ?? ''} onChange={(e) => poner('soporte', e.target.value)} aria-label="Soporte" className="rounded-lg border border-zinc-300 px-2 py-1.5 text-sm">
          <option value="">Todos los soportes</option>
          <option value="factura_proveedor">Factura del proveedor</option>
          <option value="documento_soporte">Documento soporte</option>
        </select>
        <label className="flex items-center gap-2 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm focus-within:border-marca-texto focus-within:ring-2 focus-within:ring-marca/50 sm:w-64">
          <Search className="size-4 text-zinc-500" aria-hidden="true" />
          <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Tercero o número" aria-label="Buscar" className="w-full bg-transparent outline-none" />
        </label>
      </div>
      {consulta.isError && <Alerta tipo="error">No pudimos cargar las compras. {consulta.error.message}</Alerta>}
      {!d ? (
        <div className="h-40 animate-pulse" aria-label="Cargando" />
      ) : d.filas.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-zinc-600">
          {q || soporte ? 'No hay compras con estos filtros.' : 'Todavía no hay compras. Registra la primera: la mercancía entra al inventario con su costo.'}
        </p>
      ) : (
        <ul className="divide-y divide-zinc-100">
          {d.filas.map((f) => (
            <li key={f.id}>
              <Link to={`/compras/${f.id}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-zinc-50">
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2 font-medium">
                    {f.tercero}
                    {f.anulada && <Insignia tono="gris">Anulada</Insignia>}
                    {f.documento_ambiente === 'sandbox' && <Insignia tono="amarillo">Prueba</Insignia>}
                  </span>
                  <span className="block truncate text-xs text-zinc-500">
                    {formatoDia(f.fecha)} · {textoSoporte[f.soporte]} {f.numero_factura_proveedor ?? f.documento_numero ?? ''} · {f.sucursal}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  {f.documento_estado && f.documento_estado !== 'validada' && (
                    <Insignia tono={textoEstado[f.documento_estado as keyof typeof textoEstado].tono}>
                      {textoEstado[f.documento_estado as keyof typeof textoEstado].texto}
                    </Insignia>
                  )}
                  <span className="w-28 text-right tabular-nums">{formatoCOP(f.total)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {d && d.total > 50 && (
        <div className="flex justify-between border-t border-zinc-200 px-4 py-2 text-sm">
          <button disabled={pagina <= 1} onClick={() => poner('pagina', String(pagina - 1))} className="disabled:opacity-40">
            Anteriores
          </button>
          <button disabled={pagina * 50 >= d.total} onClick={() => poner('pagina', String(pagina + 1))} className="disabled:opacity-40">
            Siguientes
          </button>
        </div>
      )}
    </Tarjeta>
  )
}

function ListaTerceros() {
  const [q, setQ] = useState('')
  const [buscado, setBuscado] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setBuscado(q.trim()), 300)
    return () => clearTimeout(t)
  }, [q])
  const consulta = useTerceros({ q: buscado, todos: true })
  const d = consulta.data
  return (
    <Tarjeta className="overflow-hidden">
      <div className="flex justify-end border-b border-zinc-200 p-3">
        <label className="flex w-full items-center gap-2 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm focus-within:border-marca-texto focus-within:ring-2 focus-within:ring-marca/50 sm:w-64">
          <Search className="size-4 text-zinc-500" aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nombre o documento" aria-label="Buscar tercero" className="w-full bg-transparent outline-none" />
        </label>
      </div>
      {consulta.isError && <Alerta tipo="error">No pudimos cargar los terceros. {consulta.error.message}</Alerta>}
      {!d ? (
        <div className="h-40 animate-pulse" aria-label="Cargando" />
      ) : d.items.length === 0 ? (
        <p className="px-4 py-10 text-center text-sm text-zinc-600">
          {buscado ? 'Ningún tercero coincide.' : 'Aquí quedan las personas y empresas a las que les compras. También se registran al hacer una compra.'}
        </p>
      ) : (
        <ul className="divide-y divide-zinc-100">
          {d.items.map((t) => (
            <li key={t.id}>
              <Link to={`/compras/terceros/${t.id}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-zinc-50">
                <span className="min-w-0">
                  <span className="flex items-center gap-2 font-medium">
                    {t.razon_social}
                    {!t.activo && <Insignia tono="gris">Inactivo</Insignia>}
                  </span>
                  <span className="block truncate text-xs text-zinc-500">
                    {t.tipo_documento === '31' ? 'NIT' : 'Doc.'} {t.numero}
                    {t.dv !== null && `-${t.dv}`}
                    {t.municipio && ` · ${t.municipio}`}
                  </span>
                </span>
                <span className="shrink-0 text-xs text-zinc-500">{t.tipo_persona === 'juridica' ? 'Empresa' : 'Persona'}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Tarjeta>
  )
}
