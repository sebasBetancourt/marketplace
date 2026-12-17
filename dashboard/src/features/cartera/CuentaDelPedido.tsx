import { useState } from 'react'
import { Link } from 'react-router'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Insignia } from '@/components/ui/Insignia'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta, puede } from '@/features/auth/permisos'
import { useRegistrarEnCartera } from '@/features/cartera/api'
import { CamposVenta } from '@/features/cartera/CamposVenta'
import { formatoDia, textoEstadoCuenta, ventaInicial, type Venta } from '@/features/cartera/textos'
import type { SubpedidoPanel } from '@/features/pedidos/api'
import { formatoCOP } from '@/lib/formato'

// Forma de pago del subpedido y su cuenta por cobrar (docs/plan-fase3-cartera.md).
// Un pedido confirmado antes de la cartera no tiene forma de pago: se registra aquí (D12).
export function CuentaDelPedido({ sub }: { sub: SubpedidoPanel }) {
  const usuario = useUsuario()
  const confirmado = sub.estado === 'confirmado' || sub.estado === 'entregado'
  if (!confirmado) return null
  if (sub.forma_pago === null) {
    return gestionaEnCuenta(usuario, 'cartera:gestionar') ? <RegistrarEnCartera sub={sub} /> : null
  }
  const c = sub.cuenta
  return (
    <Tarjeta className="p-4 text-sm">
      <h2 className="mb-2 font-semibold">Pago</h2>
      {sub.forma_pago === 'contado' || c === null ? (
        <p>{sub.forma_pago === 'contado' ? 'De contado.' : 'A crédito, sin saldo por cobrar.'}</p>
      ) : (
        <dl className="grid grid-cols-2 gap-2">
          <div className="col-span-2 flex items-center gap-2">
            <span>A crédito · {c.plazo_dias} días</span>
            <Insignia tono={textoEstadoCuenta[c.estado].tono}>{textoEstadoCuenta[c.estado].texto}</Insignia>
          </div>
          <div>
            <dt className="text-xs text-zinc-500">Saldo</dt>
            <dd className="font-semibold tabular-nums">{formatoCOP(c.saldo)}</dd>
          </div>
          <div>
            <dt className="text-xs text-zinc-500">Vence</dt>
            <dd>{c.vence_en ? formatoDia(c.vence_en) : `${c.plazo_dias} días después de entregar`}</dd>
          </div>
        </dl>
      )}
      {c && puede(usuario, 'cartera:ver') && (
        <Link
          to={`/cartera/clientes/${sub.cliente.id}`}
          className="mt-3 inline-block font-medium text-marca-texto hover:underline"
        >
          Ver estado de cuenta
        </Link>
      )}
    </Tarjeta>
  )
}

function RegistrarEnCartera({ sub }: { sub: SubpedidoPanel }) {
  const registrar = useRegistrarEnCartera(sub.id)
  const [venta, setVenta] = useState<Venta>(() => ventaInicial(sub))
  return (
    <Tarjeta className="p-4 text-sm">
      <h2 className="mb-1 font-semibold">Registrar en cartera</h2>
      <p className="mb-3 text-zinc-600">
        Este pedido se confirmó antes de la cartera. Indica cómo se vendió; a crédito, la cuenta por cobrar usa las fechas
        en que se confirmó y se entregó.
      </p>
      <CamposVenta sub={sub} venta={venta} onCambiar={setVenta} />
      {registrar.isError && (
        <div className="mt-3">
          <Alerta tipo="error">{registrar.error.message}</Alerta>
        </div>
      )}
      <Boton
        className="mt-3 w-full"
        variante="secundario"
        cargando={registrar.isPending}
        onClick={() =>
          registrar.mutate({ forma_pago: venta.forma, plazo_dias: venta.forma === 'credito' ? Number(venta.plazo) || null : null })
        }
      >
        Registrar en cartera
      </Boton>
    </Tarjeta>
  )
}
