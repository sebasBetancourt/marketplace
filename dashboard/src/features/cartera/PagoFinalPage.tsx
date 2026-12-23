import { useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { Logo } from '@/components/Logo'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { usePagoFinal } from '@/features/cartera/api'
import { formatoDia, nombreCuenta } from '@/features/cartera/textos'
import { formatoCOP } from '@/lib/formato'
import { BotonesImpresion, HojaImpresion } from '@/components/Impresion'

// Recibo de pago final: la cuenta pagada con cada abono (fecha, valor, medio y cuenta).
export function PagoFinalPage() {
  const { id } = useParams()
  const consulta = usePagoFinal(Number(id))
  const p = consulta.data
  const [vista, setVista] = useState(false)
  if (consulta.isError) return <Alerta tipo="error">{consulta.error.message}</Alerta>
  if (!p) return <div className="h-64 animate-pulse rounded-xl bg-white" aria-label="Cargando" />
  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-2 print:hidden">
        <Link to={`/cartera/clientes/${p.cliente_id}`} className="inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
          <ArrowLeft className="size-4" aria-hidden="true" /> Estado de cuenta
        </Link>
        <BotonesImpresion vista={vista} onVista={setVista} />
      </div>
      <HojaImpresion activa={vista}>
      <Tarjeta className="mx-auto max-w-2xl p-6 text-sm impresion:max-w-none impresion:border-0 impresion:shadow-none impresion:rounded-none impresion:p-0">
        <header className="mb-5 flex items-start justify-between gap-4 border-b border-zinc-200 pb-4">
          <div className="flex items-center gap-3">
            <Logo tamano={40} />
            <div>
              <p className="font-semibold">{p.sucursal}</p>
              <p className="text-xs text-zinc-500">Recibo de pago final</p>
            </div>
          </div>
          <p className="rounded-md border-2 border-green-700 px-2 py-1 text-sm font-bold text-green-800">PAGADA</p>
        </header>
        <dl className="mb-5 grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-zinc-500">Cliente</dt>
            <dd className="font-medium">{p.razon_social}</dd>
            {p.documento && <dd className="text-zinc-600">{p.documento}</dd>}
          </div>
          <div>
            <dt className="text-xs text-zinc-500">{nombreCuenta(p.cuenta)}</dt>
            <dd className="text-xl font-semibold tabular-nums">{formatoCOP(p.cuenta.total)}</dd>
            <dd className="text-zinc-600">
              Del {formatoDia(p.cuenta.fecha)} · pagada el {formatoDia(p.pagada_en)}
            </dd>
          </div>
        </dl>
        <table className="w-full text-left">
          <thead className="border-b border-zinc-200 text-xs text-zinc-600">
            <tr>
              <th className="py-2 font-medium">Fecha</th>
              <th className="py-2 font-medium">Recibo</th>
              <th className="py-2 font-medium">Medio</th>
              <th className="py-2 text-right font-medium">Valor</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {p.abonos.map((a, i) => (
              <tr key={i}>
                <td className="py-2">{formatoDia(a.fecha)}</td>
                <td className="py-2">{a.recibo ?? 'Saldo a favor'}</td>
                <td className="py-2">
                  {a.tipo === 'aplicacion_saldo_favor'
                    ? 'Saldo a favor'
                    : a.medio === 'efectivo'
                      ? 'Efectivo'
                      : `Transferencia${a.cuenta ? ` a ${a.cuenta}` : ''}`}
                </td>
                <td className="py-2 text-right tabular-nums">{formatoCOP(a.monto)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <footer className="mt-8 grid gap-8 text-xs text-zinc-500 sm:grid-cols-2">
          <p>Esta cuenta quedó totalmente pagada.</p>
          <p className="border-t border-zinc-400 pt-1 text-center">Firma y sello</p>
        </footer>
      </Tarjeta>
      </HojaImpresion>
    </>
  )
}
