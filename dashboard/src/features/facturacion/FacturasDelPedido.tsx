import { FileText } from 'lucide-react'
import { Link } from 'react-router'
import { Tarjeta } from '@/components/Tarjeta'
import { Insignia } from '@/components/ui/Insignia'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta, puede } from '@/features/auth/permisos'
import { usePendientes } from '@/features/facturacion/api'
import { textoEstado } from '@/features/facturacion/textos'
import type { SubpedidoPanel } from '@/features/pedidos/api'
import { formatoCOP } from '@/lib/formato'

// Facturas del pedido y lo que falta facturar (D8c): a mano cuando se quiera
// desde que está confirmado; al entregarlo, el panel lo ofrece.
export function FacturasDelPedido({ sub }: { sub: SubpedidoPanel }) {
  const usuario = useUsuario()
  const ver = puede(usuario, 'facturacion:ver')
  const emite = gestionaEnCuenta(usuario, 'facturacion:gestionar')
  const facturable = sub.estado === 'confirmado' || sub.estado === 'entregado'
  const pendientes = usePendientes({ subpedido: sub.id }, ver && facturable)
  const pendiente = (pendientes.data?.items.length ?? 0) > 0

  if (!ver || (!facturable && sub.facturas.length === 0)) return null
  return (
    <Tarjeta className="p-4 text-sm">
      <h2 className="mb-2 flex items-center gap-1.5 font-semibold">
        <FileText className="size-4" aria-hidden="true" /> Facturación
      </h2>
      {sub.facturas.length > 0 && (
        <ul className="mb-3 flex flex-col gap-1.5">
          {sub.facturas.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <Link to={`/facturacion/${f.id}`} className="font-medium hover:underline">
                {f.numero ?? 'Factura'}
              </Link>
              <span className="ml-auto flex items-center gap-1.5">
                {f.ambiente === 'sandbox' && <Insignia tono="amarillo">Prueba</Insignia>}
                <Insignia tono={textoEstado[f.estado].tono}>{textoEstado[f.estado].texto}</Insignia>
                <span className="tabular-nums">{formatoCOP(f.total)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {pendiente ? (
        <>
          <p className="mb-2 text-zinc-600">
            {sub.estado === 'entregado'
              ? 'Ya se entregó: ¿lo facturas ahora?'
              : sub.facturas.length > 0
                ? 'Queda una parte por facturar.'
                : 'Sin factura todavía. Puedes facturarlo ahora o al entregarlo.'}
          </p>
          {emite && (
            <Link
              to={`/facturacion/nueva?subpedido=${sub.id}`}
              className="inline-flex items-center rounded-lg bg-tinta px-3 py-1.5 font-semibold text-white shadow-sm hover:bg-tinta-hover"
            >
              Facturar
            </Link>
          )}
        </>
      ) : (
        sub.facturas.length > 0 && <p className="text-xs text-zinc-500">Todo el pedido está facturado.</p>
      )}
    </Tarjeta>
  )
}
