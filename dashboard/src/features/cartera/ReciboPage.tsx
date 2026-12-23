import { useState } from 'react'
import { ArrowLeft, ReceiptText } from 'lucide-react'
import { Link, useLocation, useParams } from 'react-router'
import { Logo } from '@/components/Logo'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import { useAnularRecibo, useRecibo } from '@/features/cartera/api'
import { formatoDia } from '@/features/cartera/textos'
import { formatoFechaHora } from '@/lib/fecha'
import { formatoCOP } from '@/lib/formato'
import { BotonesImpresion, HojaImpresion } from '@/components/Impresion'

// Recibo de caja para imprimir (o guardar como PDF desde el navegador, D9).
export function ReciboPage() {
  const { id } = useParams()
  const consulta = useRecibo(Number(id))
  const usuario = useUsuario()
  const location = useLocation()
  const [creado] = useState(() => (location.state as { creado?: boolean } | null)?.creado === true)
  const r = consulta.data
  const [vista, setVista] = useState(false)

  if (consulta.isError) return <Alerta tipo="error">No pudimos cargar el recibo. {consulta.error.message}</Alerta>
  if (!r) return <div className="h-64 animate-pulse rounded-xl bg-white" aria-label="Cargando recibo" />

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link to={`/cartera/clientes/${r.cliente_id}`} className="inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
          <ArrowLeft className="size-4" aria-hidden="true" /> Estado de cuenta
        </Link>
        <BotonesImpresion vista={vista} onVista={setVista} />
      </div>
      {creado && (
        <div className="mb-3 print:hidden">
          <Alerta tipo="info">Pago registrado.</Alerta>
        </div>
      )}
      <HojaImpresion activa={vista}>
      <Tarjeta className="mx-auto max-w-2xl p-6 text-sm impresion:max-w-none impresion:border-0 impresion:shadow-none impresion:rounded-none impresion:p-0">
        <header className="mb-5 flex items-start justify-between gap-4 border-b border-zinc-200 pb-4">
          <div className="flex items-center gap-3">
            <Logo tamano={40} />
            <div>
              <p className="font-semibold">{r.sucursal}</p>
              <p className="text-xs text-zinc-500">Recibo de caja</p>
            </div>
          </div>
          <div className="text-right">
            <p className="flex items-center justify-end gap-1.5 text-lg font-semibold">
              <ReceiptText className="size-5 impresion:hidden" aria-hidden="true" /> {r.numero}
            </p>
            <p className="text-zinc-600">{formatoDia(r.fecha)}</p>
          </div>
        </header>
        {r.anulado && (
          <div className="mb-4">
            <Alerta tipo="error">Recibo anulado: {r.motivo_anulacion}</Alerta>
          </div>
        )}
        <dl className="mb-5 grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-zinc-500">Recibimos de</dt>
            <dd className="font-medium">{r.razon_social}</dd>
            {r.documento && <dd className="text-zinc-600">{r.documento}</dd>}
          </div>
          <div>
            <dt className="text-xs text-zinc-500">Valor</dt>
            <dd className="text-xl font-semibold tabular-nums">{formatoCOP(r.valor)}</dd>
            <dd className="text-zinc-600">
              {r.medio === 'efectivo' ? 'Efectivo' : `Transferencia${r.cuenta ? ` a ${r.cuenta}` : ''}`}
              {r.referencia && ` · Ref. ${r.referencia}`}
            </dd>
          </div>
        </dl>
        <table className="w-full text-left">
          <thead className="border-b border-zinc-200 text-xs text-zinc-600">
            <tr>
              <th className="py-2 font-medium">Aplicado a</th>
              <th className="py-2 text-right font-medium">Saldo antes</th>
              <th className="py-2 text-right font-medium">Abono</th>
              <th className="py-2 text-right font-medium">Saldo después</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {r.aplicaciones.map((a) => (
              <tr key={a.cuenta_id}>
                <td className="py-2">{a.pedido_id !== null ? `Pedido #${a.pedido_id}` : `Factura ${a.numero_externo}`}</td>
                <td className="py-2 text-right tabular-nums">{formatoCOP(a.saldo_antes)}</td>
                <td className="py-2 text-right tabular-nums">{formatoCOP(a.monto)}</td>
                <td className="py-2 text-right tabular-nums">{formatoCOP(a.saldo_despues)}</td>
              </tr>
            ))}
            {r.saldo_a_favor > 0 && (
              <tr>
                <td className="py-2" colSpan={2}>
                  {r.aplicaciones.length === 0 ? 'Anticipo (saldo a favor)' : 'Queda como saldo a favor'}
                </td>
                <td className="py-2 text-right tabular-nums">{formatoCOP(r.saldo_a_favor)}</td>
                <td />
              </tr>
            )}
          </tbody>
        </table>
        {r.notas && <p className="mt-4 text-zinc-600">Notas: {r.notas}</p>}
        <footer className="mt-8 grid gap-8 text-xs text-zinc-500 sm:grid-cols-2">
          <p>
            Registró: {r.creado_por}, {formatoFechaHora(r.creado_en)}
          </p>
          <p className="border-t border-zinc-400 pt-1 text-center">Firma y sello</p>
        </footer>
      </Tarjeta>
      </HojaImpresion>
      {!r.anulado && gestionaEnCuenta(usuario, 'cartera:gestionar') && <Anular id={r.id} />}
    </>
  )
}

function Anular({ id }: { id: number }) {
  const anular = useAnularRecibo(id)
  const [abierto, setAbierto] = useState(false)
  const [motivo, setMotivo] = useState('')
  if (!abierto) {
    return (
      <div className="mx-auto mt-3 max-w-2xl print:hidden">
        <Boton variante="texto" className="!text-red-700" onClick={() => setAbierto(true)}>
          Anular recibo
        </Boton>
      </div>
    )
  }
  return (
    <Tarjeta className="mx-auto mt-3 flex max-w-2xl flex-col gap-3 p-4 text-sm print:hidden">
      <p className="text-zinc-700">
        Al anularlo, los abonos vuelven a las cuentas y se quita el saldo a favor que dejó. El número no se reutiliza.
      </p>
      <Campo etiqueta="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} />
      {anular.isError && <Alerta tipo="error">{anular.error.message}</Alerta>}
      <div className="flex gap-2">
        <Boton variante="peligro" cargando={anular.isPending} onClick={() => anular.mutate(motivo, { onSuccess: () => setAbierto(false) })}>
          Anular recibo
        </Boton>
        <Boton variante="secundario" onClick={() => setAbierto(false)}>
          Cancelar
        </Boton>
      </div>
    </Tarjeta>
  )
}
