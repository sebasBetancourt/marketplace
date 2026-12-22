import { useState } from 'react'
import { ArrowLeft, Download, FileText, ShoppingBag } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { Insignia } from '@/components/ui/Insignia'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import { formatoDia } from '@/features/cartera/textos'
import { useAnularCompra, useCompra, type Compra } from '@/features/compras/api'
import { textoRetencion, textoSoporte, textoTarifa } from '@/features/compras/textos'
import { textoEstado } from '@/features/facturacion/textos'
import { esErrorApi } from '@/lib/api/errores'
import { formatoFechaHora } from '@/lib/fecha'
import { formatoCOP, formatoMiles } from '@/lib/formato'

const claseEnlace = 'inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium shadow-xs hover:bg-zinc-50'

export function CompraPage() {
  const { id } = useParams()
  const consulta = useCompra(Number(id))
  const usuario = useUsuario()
  const c = consulta.data

  if (consulta.isError) {
    return esErrorApi(consulta.error, 404) ? (
      <EstadoVacio icono={ShoppingBag} titulo="No encontramos esta compra" descripcion="Puede que sea de otra sucursal." />
    ) : (
      <Alerta tipo="error">No pudimos cargarla. {consulta.error.message}</Alerta>
    )
  }
  if (!c) return <div className="h-64 animate-pulse rounded-xl bg-white" aria-label="Cargando" />
  const estadoDoc = c.documento_estado ? textoEstado[c.documento_estado] : null

  return (
    <div className="mx-auto max-w-4xl">
      <Link to="/compras" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
        <ArrowLeft className="size-4" aria-hidden="true" /> Compras
      </Link>
      <PageHeader
        titulo={`Compra a ${c.tercero}`}
        icono={ShoppingBag}
        acciones={c.anulada ? <Insignia tono="gris">Anulada</Insignia> : undefined}
      />
      <div className="flex flex-col gap-4">
        {c.anulada && <Alerta tipo="aviso">Anulada: {c.motivo_anulacion}. La mercancía salió del inventario y el pago volvió a la caja.</Alerta>}
        <Tarjeta className="grid gap-4 p-5 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs text-zinc-500">Vendedor</p>
            <Link to={`/compras/terceros/${c.tercero_id}`} className="font-medium hover:underline">
              {c.tercero}
            </Link>
            <p className="text-zinc-600">{c.tercero_documento}</p>
          </div>
          <div>
            <p className="text-xs text-zinc-500">Detalle</p>
            <p>
              {formatoDia(c.fecha)} · {c.sucursal}
            </p>
            <p className="text-zinc-600">
              De contado, {c.medio === 'efectivo' ? 'en efectivo' : `por transferencia${c.cuenta ? ` (${c.cuenta})` : ''}`}
            </p>
            {c.observacion && <p className="text-zinc-600">{c.observacion}</p>}
            <p className="text-xs text-zinc-500">
              Registró {c.creado_por}, {formatoFechaHora(c.creado_en)}
            </p>
          </div>
          <div className="sm:col-span-2">
            <p className="text-xs text-zinc-500">Soporte</p>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">
                {textoSoporte[c.soporte]} {c.numero_factura_proveedor ?? c.documento_numero ?? ''}
              </span>
              {c.documento_ambiente === 'sandbox' && <Insignia tono="amarillo">Prueba</Insignia>}
              {estadoDoc && <Insignia tono={estadoDoc.tono}>{estadoDoc.texto}</Insignia>}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {c.documento_id && (
                <Link to={`/facturacion/${c.documento_id}`} className={claseEnlace}>
                  <FileText className="size-4" aria-hidden="true" /> Ver el documento soporte
                </Link>
              )}
              {c.con_adjunto && (
                <a href={`/api/compras/${c.id}/adjunto`} className={claseEnlace}>
                  <Download className="size-4" aria-hidden="true" /> Factura del proveedor
                </a>
              )}
            </div>
            {c.documento_estado === 'rechazada' && (
              <p className="mt-2 text-amber-800">El documento soporte fue rechazado: corrígelo y reintenta, o descártalo para anular la compra.</p>
            )}
          </div>
        </Tarjeta>
        <Lineas c={c} />
        {!c.anulada && c.soporte === 'factura_proveedor' && gestionaEnCuenta(usuario, 'compras:gestionar') && <Anular id={c.id} />}
      </div>
    </div>
  )
}

function Lineas({ c }: { c: Compra }) {
  return (
    <Tarjeta className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-zinc-50 text-xs text-zinc-600">
            <tr>
              <th className="px-4 py-2 font-medium">Producto o gasto</th>
              <th className="px-4 py-2 text-right font-medium">Cant.</th>
              <th className="px-4 py-2 text-right font-medium">Costo</th>
              <th className="px-4 py-2 text-right font-medium">IVA</th>
              <th className="px-4 py-2 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {c.lineas.map((l) => (
              <tr key={l.id}>
                <td className="px-4 py-2">
                  {l.nombre}
                  <span className="block text-xs text-zinc-500">
                    {l.producto_id ? `${l.codigo} · entró al inventario` : `${l.categoria ?? ''}${l.deducible ? ' · deducible' : ' · no deducible'}`}
                  </span>
                </td>
                <td className="px-4 py-2 text-right tabular-nums">{formatoMiles(l.cantidad)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{formatoCOP(l.precio)}</td>
                <td className="px-4 py-2 text-right tabular-nums">
                  {formatoCOP(l.iva)} <span className="text-xs text-zinc-500">{l.iva_pct} %</span>
                </td>
                <td className="px-4 py-2 text-right tabular-nums">{formatoCOP(l.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="flex flex-col items-end gap-0.5 border-t border-zinc-200 px-4 py-3 text-sm">
        <div className="flex gap-6">
          <dt className="text-zinc-600">Subtotal</dt>
          <dd className="w-28 text-right tabular-nums">{formatoCOP(c.subtotal)}</dd>
        </div>
        <div className="flex gap-6">
          <dt className="text-zinc-600">IVA</dt>
          <dd className="w-28 text-right tabular-nums">{formatoCOP(c.iva)}</dd>
        </div>
        <div className="flex gap-6 font-semibold">
          <dt>Total</dt>
          <dd className="w-28 text-right tabular-nums">{formatoCOP(c.total)}</dd>
        </div>
        {c.retenciones.map((r) => (
          <div key={r.codigo} className="flex gap-6 text-zinc-600">
            <dt>
              {textoRetencion(r.codigo)} ({textoTarifa(r.tarifa)})
            </dt>
          </div>
        ))}
        {c.total_retenciones > 0 && (
          <div className="flex gap-6 text-zinc-600">
            <dt>Retenciones</dt>
            <dd className="w-28 text-right tabular-nums">−{formatoCOP(c.total_retenciones)}</dd>
          </div>
        )}
        <div className="flex gap-6">
          <dt className="text-zinc-600">Pagado</dt>
          <dd className="w-28 text-right tabular-nums">{formatoCOP(c.pagado)}</dd>
        </div>
      </dl>
    </Tarjeta>
  )
}

function Anular({ id }: { id: number }) {
  const anular = useAnularCompra(id)
  const [abierto, setAbierto] = useState(false)
  const [motivo, setMotivo] = useState('')
  if (!abierto) {
    return (
      <Boton variante="texto" className="w-fit !text-red-700" onClick={() => setAbierto(true)}>
        Anular compra
      </Boton>
    )
  }
  return (
    <Tarjeta className="flex flex-col gap-3 p-4 text-sm">
      <p className="text-zinc-700">La mercancía sale del inventario y el pago vuelve a donde salió (la caja o la cuenta).</p>
      <Campo etiqueta="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} />
      {anular.isError && <Alerta tipo="error">{anular.error.message}</Alerta>}
      <div className="flex gap-2">
        <Boton cargando={anular.isPending} disabled={!motivo.trim()} onClick={() => anular.mutate(motivo)}>
          Anular
        </Boton>
        <Boton variante="secundario" onClick={() => setAbierto(false)}>
          Cancelar
        </Boton>
      </div>
    </Tarjeta>
  )
}
