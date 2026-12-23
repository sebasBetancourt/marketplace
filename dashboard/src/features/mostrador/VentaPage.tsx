import { useState } from 'react'
import { ArrowLeft, FileText, Printer, ReceiptText, Store, TriangleAlert } from 'lucide-react'
import { Link, useLocation, useParams } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { Logo } from '@/components/Logo'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { Selector } from '@/components/ui/Selector'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import { useCuentasBancarias } from '@/features/cartera/api'
import { useAnularVenta, useDevolver, useVentaMostrador, type VentaMostrador } from '@/features/mostrador/api'
import { esErrorApi } from '@/lib/api/errores'
import { formatoFechaHora } from '@/lib/fecha'
import { formatoCOP, formatoMiles } from '@/lib/formato'

// Mini recibo de una venta de mostrador (D16): documento interno, no es factura.
// Se imprime solo si el cliente lo pide.
export function VentaPage() {
  const { id } = useParams()
  const consulta = useVentaMostrador(Number(id))
  const usuario = useUsuario()
  const location = useLocation()
  const [nueva] = useState(() => (location.state as { nueva?: boolean } | null)?.nueva === true)
  const v = consulta.data
  const vende = gestionaEnCuenta(usuario, 'mostrador:vender')

  if (consulta.isError) {
    return esErrorApi(consulta.error, 404) ? (
      <EstadoVacio icono={ReceiptText} titulo="No encontramos esta venta" descripcion="Puede que el enlace esté incompleto o que sea de otra sucursal." />
    ) : (
      <Alerta tipo="error">No pudimos cargar la venta. {consulta.error.message}</Alerta>
    )
  }
  if (!v) return <div className="h-64 animate-pulse rounded-xl bg-white" aria-label="Cargando venta" />

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link to="/mostrador/ventas" className="inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
          <ArrowLeft className="size-4" aria-hidden="true" /> Ventas
        </Link>
        <div className="flex gap-2">
          {vende && (
            <Link
              to="/mostrador"
              className="inline-flex items-center gap-1.5 rounded-lg bg-tinta px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-tinta-hover"
            >
              <Store className="size-4" aria-hidden="true" /> Nueva venta
            </Link>
          )}
          <Boton variante="secundario" onClick={() => window.print()}>
            <Printer className="mr-1.5 size-4" aria-hidden="true" /> Imprimir
          </Boton>
        </div>
      </div>
      {nueva && (
        <div className="mx-auto mb-3 max-w-md print:hidden">
          <Alerta tipo="info">
            Venta registrada.{v.vueltas !== null && v.vueltas > 0 ? ` Vueltas: ${formatoCOP(v.vueltas)}.` : ''} Imprime el recibo solo
            si el cliente lo pide.
          </Alerta>
        </div>
      )}
      <Recibo v={v} />
      <Facturacion v={v} />
      {vende && !v.anulada && (
        <div className="mx-auto mt-3 flex max-w-md flex-col gap-3 print:hidden">
          {v.lineas.some((l) => l.devuelto < l.cantidad) && <Devolver v={v} />}
          {v.puede_anular ? (
            <Anular id={v.id} />
          ) : (
            <p className="text-xs text-zinc-500">
              {v.factura
                ? 'Está facturada: no se anula, se corrige con una nota crédito.'
                : v.devoluciones.length > 0
                  ? 'Tiene devoluciones: ya no se anula.'
                  : 'Se anula hasta 2 días después; ahora solo se devuelve.'}
            </p>
          )}
        </div>
      )}
    </>
  )
}

// La factura electrónica de la venta (fase 6, D8): facturar, verla, y el aviso
// cuando una devolución espera su nota crédito.
function Facturacion({ v }: { v: VentaMostrador }) {
  const usuario = useUsuario()
  const emite = gestionaEnCuenta(usuario, 'facturacion:gestionar')
  if (v.anulada || (!v.factura && !emite)) return null
  return (
    <div className="mx-auto mt-3 flex max-w-md flex-col gap-2 print:hidden">
      {v.nota_pendiente && v.factura && (
        <Alerta tipo="aviso">
          <span className="inline-flex items-start gap-1.5">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              Esta venta está facturada y tiene una devolución: emite la nota crédito en{' '}
              <Link to={`/facturacion/${v.factura.id}`} className="font-medium underline">
                su factura
              </Link>
              .
            </span>
          </span>
        </Alerta>
      )}
      {v.factura ? (
        <p className="text-sm text-zinc-700">
          Facturada:{' '}
          <Link to={`/facturacion/${v.factura.id}`} className="font-medium underline">
            {v.factura.numero ?? 'ver factura'}
          </Link>
          {v.factura.ambiente === 'sandbox' && ' (prueba)'}
        </p>
      ) : (
        <Link
          to={`/facturacion/nueva?venta=${v.id}`}
          className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm font-medium shadow-xs hover:bg-zinc-50"
        >
          <FileText className="size-4" aria-hidden="true" /> Facturar esta venta
        </Link>
      )}
    </div>
  )
}

function Recibo({ v }: { v: VentaMostrador }) {
  return (
    <Tarjeta className="mx-auto max-w-md p-5 text-sm print:max-w-[80mm] print:border-0 print:p-0 print:text-xs">
      <header className="mb-3 flex items-start justify-between gap-3 border-b border-dashed border-zinc-300 pb-3">
        <div className="flex items-center gap-2">
          <Logo tamano={32} />
          <div>
            <p className="font-semibold">{v.sucursal}</p>
            {v.sucursal_whatsapp && <p className="text-xs text-zinc-500">{v.sucursal_whatsapp}</p>}
          </div>
        </div>
        <div className="text-right">
          <p className="font-semibold">{v.numero}</p>
          <p className="text-xs text-zinc-600">{formatoFechaHora(v.creado_en)}</p>
        </div>
      </header>
      {v.anulada && <p className="mb-2 font-semibold text-red-700">ANULADA: {v.motivo_anulacion}</p>}
      <p className="mb-2 text-xs text-zinc-600">
        Cliente: {v.cliente ?? 'Consumidor final'}
        {v.cliente_documento && ` · ${v.cliente_documento}`}
      </p>
      <ul className="divide-y divide-dashed divide-zinc-200">
        {v.lineas.map((l) => (
          <li key={l.id} className="py-1.5">
            <p>{l.nombre}</p>
            <p className="flex justify-between text-xs text-zinc-600">
              <span>
                {formatoMiles(l.cantidad)} × {formatoCOP(l.precio)} + IVA {l.iva_pct} %
                {l.devuelto > 0 && ` · devueltos ${formatoMiles(l.devuelto)}`}
              </span>
              <span className="tabular-nums text-zinc-900">{formatoCOP(l.total)}</span>
            </p>
          </li>
        ))}
      </ul>
      <dl className="mt-2 flex flex-col gap-0.5 border-t border-dashed border-zinc-300 pt-2">
        <Fila texto="Subtotal" valor={formatoCOP(v.subtotal)} />
        <Fila texto="IVA" valor={formatoCOP(v.iva)} />
        <Fila texto="Total" valor={formatoCOP(v.total)} fuerte />
        {v.pagos.map((p, i) => (
          <Fila key={i} texto={p.medio === 'efectivo' ? 'Efectivo' : `Transferencia${p.cuenta ? ` ${p.cuenta}` : ''}`} valor={formatoCOP(p.valor)} />
        ))}
        {v.efectivo_recibido !== null && <Fila texto="Recibido" valor={formatoCOP(v.efectivo_recibido)} />}
        {v.vueltas !== null && <Fila texto="Vueltas" valor={formatoCOP(v.vueltas)} />}
        {v.devuelto > 0 && <Fila texto="Devuelto" valor={`−${formatoCOP(v.devuelto)}`} />}
      </dl>
      <p className="mt-3 text-center text-xs text-zinc-500">
        Atendió {v.cajero}. Documento interno: no es una factura electrónica.
      </p>
    </Tarjeta>
  )
}

function Fila({ texto, valor, fuerte }: { texto: string; valor: string; fuerte?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${fuerte ? 'text-base font-semibold' : ''}`}>
      <dt className={fuerte ? '' : 'text-zinc-600'}>{texto}</dt>
      <dd className="tabular-nums">{valor}</dd>
    </div>
  )
}

function Anular({ id }: { id: number }) {
  const anular = useAnularVenta(id)
  const [abierto, setAbierto] = useState(false)
  const [motivo, setMotivo] = useState('')
  if (!abierto) {
    return (
      <Boton variante="texto" className="w-fit !text-red-700" onClick={() => setAbierto(true)}>
        Anular venta
      </Boton>
    )
  }
  return (
    <Tarjeta className="flex flex-col gap-3 p-4 text-sm">
      <p className="text-zinc-700">Todo vuelve: los productos al inventario y el dinero sale de la caja (o de la cuenta). El número no se reutiliza.</p>
      <Campo etiqueta="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} />
      {anular.isError && <Alerta tipo="error">{anular.error.message}</Alerta>}
      <div className="flex gap-2">
        <Boton className="!bg-red-700 hover:!bg-red-800" cargando={anular.isPending} onClick={() => anular.mutate(motivo, { onSuccess: () => setAbierto(false) })}>
          Anular venta
        </Boton>
        <Boton variante="secundario" onClick={() => setAbierto(false)}>
          Cancelar
        </Boton>
      </div>
    </Tarjeta>
  )
}

// Devolución de algunas líneas o cantidades (D7): el stock vuelve y el dinero sale.
function Devolver({ v }: { v: VentaMostrador }) {
  const devolver = useDevolver(v.id)
  const bancarias = useCuentasBancarias()
  const [abierto, setAbierto] = useState(false)
  const [cantidades, setCantidades] = useState<Record<number, number>>({})
  const [motivo, setMotivo] = useState('')
  const [medio, setMedio] = useState<'efectivo' | 'transferencia'>('efectivo')
  const [cuenta, setCuenta] = useState('')
  const cuentas = (bancarias.data?.items ?? []).filter((c) => c.activa && (c.sucursal_id === null || c.sucursal_id === v.sucursal_id))

  if (!abierto) {
    return (
      <Boton variante="secundario" className="w-fit" onClick={() => setAbierto(true)}>
        Registrar devolución
      </Boton>
    )
  }
  const elegidas = Object.entries(cantidades).filter(([, c]) => c > 0)
  return (
    <Tarjeta className="flex flex-col gap-3 p-4 text-sm">
      <h2 className="font-semibold">Devolución</h2>
      <ul className="flex flex-col gap-2">
        {v.lineas
          .filter((l) => l.devuelto < l.cantidad)
          .map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-3">
              <span className="min-w-0">
                {l.nombre}
                <span className="block text-xs text-zinc-500">Se pueden devolver {formatoMiles(l.cantidad - l.devuelto)}</span>
              </span>
              <input
                inputMode="numeric"
                value={cantidades[l.id] || ''}
                onChange={(e) =>
                  setCantidades({ ...cantidades, [l.id]: Math.min(Number(e.target.value.replace(/\D/g, '') || 0), l.cantidad - l.devuelto) })
                }
                aria-label={`Cantidad a devolver de ${l.nombre}`}
                className="w-20 rounded-md border border-zinc-300 px-2 py-1.5 text-right tabular-nums"
              />
            </li>
          ))}
      </ul>
      <Selector etiqueta="El dinero sale de" value={medio} onChange={(e) => setMedio(e.target.value as 'efectivo' | 'transferencia')}>
        <option value="efectivo">La caja (efectivo)</option>
        <option value="transferencia">Una cuenta bancaria</option>
      </Selector>
      {medio === 'transferencia' && (
        <Selector etiqueta="Cuenta" value={cuenta} onChange={(e) => setCuenta(e.target.value)}>
          <option value="">Elige la cuenta</option>
          {cuentas.map((c) => (
            <option key={c.id} value={c.id}>
              {c.banco} {c.numero.slice(-4).padStart(8, '*')}
            </option>
          ))}
        </Selector>
      )}
      <Campo etiqueta="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} />
      {devolver.isError && <Alerta tipo="error">{devolver.error.message}</Alerta>}
      <div className="flex gap-2">
        <Boton
          disabled={elegidas.length === 0}
          cargando={devolver.isPending}
          onClick={() =>
            devolver.mutate(
              {
                lineas: elegidas.map(([id, c]) => ({ detalle_id: Number(id), cantidad: c })),
                motivo,
                medio,
                cuenta_bancaria_id: medio === 'transferencia' ? Number(cuenta) || null : null,
              },
              {
                onSuccess: () => {
                  setAbierto(false)
                  setCantidades({})
                  setMotivo('')
                },
              },
            )
          }
        >
          Registrar devolución
        </Boton>
        <Boton variante="secundario" onClick={() => setAbierto(false)}>
          Cancelar
        </Boton>
      </div>
    </Tarjeta>
  )
}
