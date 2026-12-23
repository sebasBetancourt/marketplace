import { useEffect, useState } from 'react'
import { ReceiptText, Search, Store } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Insignia } from '@/components/ui/Insignia'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import { useVentasMostrador } from '@/features/mostrador/api'
import { formatoFechaHora } from '@/lib/fecha'
import { formatoCOP } from '@/lib/formato'

// Ventas de mostrador, de la más reciente. Se busca por número o cliente.
export function VentasPage() {
  const usuario = useUsuario()
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const pagina = Number(params.get('pagina')) || 1
  const [texto, setTexto] = useState(q)
  const consulta = useVentasMostrador({ q, pagina })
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

  return (
    <>
      <PageHeader
        titulo="Ventas de mostrador"
        icono={ReceiptText}
        acciones={
          gestionaEnCuenta(usuario, 'mostrador:vender') && (
            <Link
              to="/mostrador"
              className="inline-flex items-center gap-1.5 rounded-lg bg-tinta px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-tinta-hover"
            >
              <Store className="size-4" aria-hidden="true" /> Vender
            </Link>
          )
        }
      />
      {consulta.isError && <Alerta tipo="error">No pudimos cargar las ventas. {consulta.error.message}</Alerta>}
      <Tarjeta className="overflow-hidden">
        <div className="border-b border-zinc-200 p-3">
          <label className="flex items-center gap-2 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm focus-within:border-marca-texto focus-within:ring-2 focus-within:ring-marca/50 sm:w-72">
            <Search className="size-4 text-zinc-500" aria-hidden="true" />
            <input
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Buscar por número o cliente"
              aria-label="Buscar ventas"
              className="w-full bg-transparent outline-none"
            />
          </label>
        </div>
        {!d ? (
          <div className="h-40 animate-pulse" aria-label="Cargando" />
        ) : d.filas.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-zinc-600">{q ? `Ninguna venta coincide con “${q}”.` : 'Todavía no hay ventas de mostrador.'}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-50 text-xs text-zinc-600">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Venta</th>
                  <th className="px-4 py-2.5 font-medium">Cliente</th>
                  <th className="px-4 py-2.5 font-medium">Pago</th>
                  <th className="px-4 py-2.5 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {d.filas.map((v) => (
                  <tr key={v.id}>
                    <td className="px-4 py-2.5">
                      <Link to={`/mostrador/ventas/${v.id}`} className="font-medium hover:underline">
                        {v.numero}
                      </Link>
                      <p className="text-xs text-zinc-500">
                        {formatoFechaHora(v.creado_en)} · {v.cajero}
                      </p>
                    </td>
                    <td className="px-4 py-2.5">{v.cliente ?? <span className="text-zinc-500">Consumidor final</span>}</td>
                    <td className="px-4 py-2.5 text-zinc-600">{v.medios.map((m) => (m === 'efectivo' ? 'Efectivo' : 'Transferencia')).join(' + ')}</td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap tabular-nums">
                      {v.anulada ? <Insignia tono="rojo">Anulada</Insignia> : formatoCOP(v.total)}
                      {!v.anulada && v.devuelto > 0 && <p className="text-xs text-zinc-500">Devuelto {formatoCOP(v.devuelto)}</p>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {d && d.total > d.filas.length && (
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
