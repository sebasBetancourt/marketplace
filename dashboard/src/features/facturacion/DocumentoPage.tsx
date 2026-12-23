import { useState } from 'react'
import { ArrowLeft, Download, ExternalLink, FileText, RotateCw, TriangleAlert } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { claseBoton } from '@/components/ui/claseBoton'
import { Campo } from '@/components/ui/Campo'
import { Insignia } from '@/components/ui/Insignia'
import { Selector } from '@/components/ui/Selector'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import { soloPesos } from '@/features/caja/textos'
import { formatoDia } from '@/features/cartera/textos'
import { useCuentasBancarias } from '@/features/cartera/api'
import { useDescartar, useDocumento, useNota, useNotaAjuste, useReintentar, type DocumentoElectronico } from '@/features/facturacion/api'
import { VistaPdf } from '@/features/facturacion/VistaPdf'
import { conceptosAjuste, conceptosCredito, conceptosDebito, textoConcepto, textoEstado, textoTipo } from '@/features/facturacion/textos'
import { esErrorApi } from '@/lib/api/errores'
import { formatoFechaHora } from '@/lib/fecha'
import { formatoCOP, formatoMiles } from '@/lib/formato'

const claseEnlace = claseBoton('secundario')

export function DocumentoPage() {
  const { id } = useParams()
  const consulta = useDocumento(Number(id))
  const usuario = useUsuario()
  const d = consulta.data
  const gestiona = gestionaEnCuenta(usuario, 'facturacion:gestionar')
  const gestionaCompras = gestionaEnCuenta(usuario, 'compras:gestionar')

  if (consulta.isError) {
    return esErrorApi(consulta.error, 404) ? (
      <EstadoVacio icono={FileText} titulo="No encontramos este documento" descripcion="Puede que sea de otra sucursal." />
    ) : (
      <Alerta tipo="error">No pudimos cargarlo. {consulta.error.message}</Alerta>
    )
  }
  if (!d) return <div className="h-64 animate-pulse rounded-xl bg-white" aria-label="Cargando" />

  const estado = textoEstado[d.estado]
  // Documento soporte y nota de ajuste: la contraparte es el vendedor (fase 8).
  const deCompra = d.tipo === 'documento_soporte' || d.tipo === 'nota_ajuste'
  const volver = d.factura_id
    ? { a: `/facturacion/${d.factura_id}`, texto: `${d.tipo === 'nota_ajuste' ? 'Documento soporte' : 'Factura'} ${d.factura_numero ?? ''}` }
    : d.compra_id
      ? { a: `/compras/${d.compra_id}`, texto: 'Compra' }
      : { a: '/facturacion', texto: 'Facturación' }
  return (
    <div className="mx-auto max-w-4xl">
      <Link to={volver.a} className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
        <ArrowLeft className="size-4" aria-hidden="true" /> {volver.texto}
      </Link>
      <PageHeader
        titulo={`${textoTipo[d.tipo]} ${d.numero ?? ''}`}
        icono={FileText}
        acciones={
          <>
            {d.ambiente === 'sandbox' && <Insignia tono="amarillo">Prueba</Insignia>}
            <Insignia tono={estado.tono}>{estado.texto}</Insignia>
          </>
        }
      />
      <div className="flex flex-col gap-4">
        {d.estado === 'enviando' && (
          <Alerta tipo="aviso">
            Factus no ha respondido. Se reintenta solo (con el mismo código, sin duplicar); esta página se actualiza.
            {d.ultimo_error && ` Último error: ${d.ultimo_error}`}
          </Alerta>
        )}
        {d.estado === 'rechazada' && <Rechazada d={d} gestiona={gestiona} deCompra={deCompra} />}
        {d.devoluciones_sin_nota.length > 0 && (
          <Alerta tipo="aviso">
            <span className="inline-flex items-start gap-1.5">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>
                Esta venta tuvo {d.devoluciones_sin_nota.length === 1 ? 'una devolución' : `${d.devoluciones_sin_nota.length} devoluciones`} en el mostrador (
                {formatoCOP(d.devoluciones_sin_nota.reduce((a, x) => a + x.total, 0))}) que esperan su nota crédito.
              </span>
            </span>
          </Alerta>
        )}
        <Tarjeta className="grid gap-4 p-5 text-sm sm:grid-cols-2">
          <div>
            <p className="text-xs text-zinc-500">{deCompra ? 'Vendedor' : 'Cliente'}</p>
            <p className="font-medium">{d.cliente.razon_social}</p>
            <p className="text-zinc-600">
              {d.cliente.tipo_documento === '31' ? 'NIT' : 'Doc.'} {d.cliente.numero}
              {d.cliente.dv && `-${d.cliente.dv}`}
              {d.cliente.email && ` · ${d.cliente.email}`}
            </p>
          </div>
          <div>
            <p className="text-xs text-zinc-500">Detalle</p>
            <p>
              {d.sucursal} · {d.forma_pago === 'credito' ? `A crédito${d.vence_en ? `, vence el ${formatoDia(d.vence_en)}` : ''}` : 'De contado'}
            </p>
            {d.concepto !== null && <p className="text-zinc-600">{textoConcepto(d.tipo, d.concepto)}</p>}
            {d.observacion && <p className="text-zinc-600">{d.observacion}</p>}
            <p className="text-xs text-zinc-500">
              Emitió {d.creado_por}, {formatoFechaHora(d.creado_en)}
              {d.validado_en && ` · validada ${formatoFechaHora(d.validado_en)}`}
            </p>
          </div>
          {d.cufe && (
            <div className="sm:col-span-2">
              <p className="text-xs text-zinc-500">{d.tipo === 'factura' ? 'CUFE' : d.tipo === 'documento_soporte' ? 'CUDS' : 'CUDE'}</p>
              <p className="font-mono text-xs break-all">{d.cufe}</p>
            </div>
          )}
          {d.subpedidos.length > 0 && (
            <p className="text-zinc-600 sm:col-span-2">
              Pedidos:{' '}
              {d.subpedidos.map((s, i) => (
                <span key={s.subpedido_id}>
                  {i > 0 && ', '}
                  <Link to={`/pedidos/${s.subpedido_id}`} className="underline">
                    #{s.pedido_id}
                  </Link>
                </span>
              ))}
            </p>
          )}
          {d.compra_id && d.tipo === 'documento_soporte' && (
            <p className="text-zinc-600 sm:col-span-2">
              <Link to={`/compras/${d.compra_id}`} className="underline">
                Ver la compra
              </Link>
            </p>
          )}
          {d.venta_mostrador_id && (
            <p className="text-zinc-600 sm:col-span-2">
              <Link to={`/mostrador/ventas/${d.venta_mostrador_id}`} className="underline">
                Venta de mostrador
              </Link>
            </p>
          )}
          {d.estado === 'validada' && (
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              {d.con_pdf && <VistaPdf url={`/api/facturacion/documentos/${d.id}/pdf`} titulo={`${textoTipo[d.tipo]} ${d.numero ?? ''}`} />}
              <a href={`/api/facturacion/documentos/${d.id}/pdf`} className={claseEnlace}>
                <Download className="size-4" aria-hidden="true" /> PDF
              </a>
              <a href={`/api/facturacion/documentos/${d.id}/xml`} className={claseEnlace}>
                <Download className="size-4" aria-hidden="true" /> XML
              </a>
              {d.qr && (
                <a href={d.qr} target="_blank" rel="noopener noreferrer" className={claseEnlace}>
                  <ExternalLink className="size-4" aria-hidden="true" /> Ver en la DIAN
                </a>
              )}
            </div>
          )}
        </Tarjeta>
        <Lineas d={d} />
        {(d.tipo === 'factura' || d.tipo === 'documento_soporte') && d.notas.length > 0 && (
          <Tarjeta className="overflow-hidden">
            <h2 className="border-b border-zinc-200 px-4 py-3 text-sm font-semibold">Notas</h2>
            <ul className="divide-y divide-zinc-100">
              {d.notas.map((n) => (
                <li key={n.id}>
                  <Link to={`/facturacion/${n.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm hover:bg-zinc-50">
                    <span>
                      {textoTipo[n.tipo]} {n.numero ?? ''} · {textoConcepto(n.tipo, n.concepto)}
                    </span>
                    <span className="flex items-center gap-2">
                      <Insignia tono={textoEstado[n.estado].tono}>{textoEstado[n.estado].texto}</Insignia>
                      <span className="tabular-nums">{formatoCOP(n.total)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Tarjeta>
        )}
        {d.tipo === 'factura' && d.estado === 'validada' && gestiona && <Notas d={d} />}
        {d.tipo === 'documento_soporte' && d.estado === 'validada' && gestionaCompras && <NotaAjuste d={d} />}
      </div>
    </div>
  )
}

function Lineas({ d }: { d: DocumentoElectronico }) {
  return (
    <Tarjeta className="overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-zinc-50 text-xs text-zinc-600">
            <tr>
              <th className="px-4 py-2 font-medium">Producto</th>
              <th className="px-4 py-2 text-right font-medium">Cant.</th>
              <th className="px-4 py-2 text-right font-medium">Precio</th>
              <th className="px-4 py-2 text-right font-medium">Desc.</th>
              <th className="px-4 py-2 text-right font-medium">IVA</th>
              <th className="px-4 py-2 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {d.lineas.map((l) => (
              <tr key={l.id}>
                <td className="px-4 py-2">
                  {l.nombre}
                  <span className="block text-xs text-zinc-500">
                    {l.codigo} · {l.unidad}
                    {l.devuelto > 0 && ` · corregidas ${formatoMiles(l.devuelto)}`}
                  </span>
                </td>
                <td className="px-4 py-2 text-right tabular-nums">{formatoMiles(l.cantidad)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{formatoCOP(l.precio)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{l.descuento > 0 ? `−${formatoCOP(l.descuento)}` : '—'}</td>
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
        {(
          [
            ['Subtotal', d.subtotal],
            ['Descuento', -d.descuento],
            ['IVA', d.iva],
          ] as const
        )
          .filter(([t, v]) => t !== 'Descuento' || v !== 0)
          .map(([t, v]) => (
            <div key={t} className="flex gap-6">
              <dt className="text-zinc-600">{t}</dt>
              <dd className="w-28 text-right tabular-nums">{v < 0 ? `−${formatoCOP(-v)}` : formatoCOP(v)}</dd>
            </div>
          ))}
        <div className="flex gap-6 font-semibold">
          <dt>Total</dt>
          <dd className="w-28 text-right tabular-nums">{formatoCOP(d.total)}</dd>
        </div>
        {d.total_retenciones > 0 && (
          <>
            <div className="flex gap-6 text-zinc-600">
              <dt>Retenciones</dt>
              <dd className="w-28 text-right tabular-nums">−{formatoCOP(d.total_retenciones)}</dd>
            </div>
            <div className="flex gap-6">
              <dt className="text-zinc-600">Pagado</dt>
              <dd className="w-28 text-right tabular-nums">{formatoCOP(d.total - d.total_retenciones)}</dd>
            </div>
          </>
        )}
        {d.total_factus !== null && d.total_factus !== d.total && (
          <p className="text-xs text-amber-800">Factus calculó {formatoCOP(d.total_factus)} (diferencia de redondeo).</p>
        )}
      </dl>
    </Tarjeta>
  )
}

function Rechazada({ d, gestiona, deCompra }: { d: DocumentoElectronico; gestiona: boolean; deCompra: boolean }) {
  const reintentar = useReintentar(d.id)
  const descartar = useDescartar(d.id)
  const errores = Object.entries(d.errores_dian ?? {})
  return (
    <Tarjeta className="flex flex-col gap-3 border-red-200 p-4 text-sm">
      <p className="font-semibold text-red-800">La DIAN o Factus la rechazaron: {d.ultimo_error}</p>
      {errores.length > 0 && (
        <ul className="list-disc pl-5 text-zinc-700">
          {errores.map(([k, v]) => (
            <li key={k}>
              {k}: {String(v)}
            </li>
          ))}
        </ul>
      )}
      {deCompra ? (
        <p className="text-zinc-600">
          Por lo general son los datos del vendedor: corrígelos en{' '}
          <Link to={`/compras/terceros/${d.tercero_id}`} className="underline">
            su ficha
          </Link>{' '}
          y reintenta. Si no lo vas a emitir, descártalo: {d.tipo === 'documento_soporte' ? 'la compra se anula y se revierte (inventario y pago)' : 'se revierte lo que movió (inventario y reintegro)'}.
        </p>
      ) : (
        <p className="text-zinc-600">
          Por lo general son los datos fiscales del cliente: corrígelos en{' '}
          <Link to={`/clientes/${d.cliente.id}`} className="underline">
            su ficha
          </Link>{' '}
          y reintenta. Si no la vas a emitir, descártala: se revierte lo que movió (stock y cobro).
        </p>
      )}
      {reintentar.isError && <Alerta tipo="error">{reintentar.error.message}</Alerta>}
      {descartar.isError && <Alerta tipo="error">{descartar.error.message}</Alerta>}
      {gestiona && (
        <div className="flex gap-2">
          <Boton cargando={reintentar.isPending} onClick={() => reintentar.mutate()}>
            <RotateCw className="mr-1.5 size-4" aria-hidden="true" /> Reintentar
          </Boton>
          <Boton variante="texto" className="!text-red-700" cargando={descartar.isPending} onClick={() => confirm('¿Descartar este documento?') && descartar.mutate()}>
            Descartar
          </Boton>
        </div>
      )}
    </Tarjeta>
  )
}

// Notas crédito y débito (D11, D12).
function Notas({ d }: { d: DocumentoElectronico }) {
  const [tipo, setTipo] = useState<'credito' | 'debito' | null>(null)
  if (!tipo) {
    return (
      <div className="flex flex-wrap gap-2">
        <Boton variante="secundario" onClick={() => setTipo('credito')}>
          Nota crédito
        </Boton>
        <Boton variante="secundario" onClick={() => setTipo('debito')}>
          Nota débito
        </Boton>
      </div>
    )
  }
  return tipo === 'credito' ? <NotaCredito d={d} onCerrar={() => setTipo(null)} /> : <NotaDebito d={d} onCerrar={() => setTipo(null)} />
}

function NotaCredito({ d, onCerrar }: { d: DocumentoElectronico; onCerrar: () => void }) {
  const nota = useNota(d.id, 'credito')
  const [concepto, setConcepto] = useState(1)
  const [valores, setValores] = useState<Record<number, number>>({})
  const [motivo, setMotivo] = useState('')
  const porCantidad = concepto === 1
  const lineas = Object.entries(valores)
    .filter(([, v]) => v > 0)
    .map(([id, v]) => (porCantidad ? { detalle_id: Number(id), cantidad: v } : { detalle_id: Number(id), valor: v }))

  return (
    <Tarjeta className="flex flex-col gap-3 p-4 text-sm">
      <h2 className="font-semibold">Nota crédito</h2>
      <Selector etiqueta="Concepto" value={concepto} onChange={(e) => (setConcepto(Number(e.target.value)), setValores({}))}>
        {conceptosCredito.map((c) => (
          <option key={c.valor} value={c.valor}>
            {c.texto}
          </option>
        ))}
      </Selector>
      <p className="text-xs text-zinc-600">
        {concepto === 2
          ? 'Anula todo lo que queda de la factura.'
          : concepto === 1
            ? 'Los productos vuelven al inventario y el bono ganado con ellos se descuenta.'
            : 'Un valor sin IVA por línea. No mueve el inventario.'}{' '}
        {d.origen === 'mostrador'
          ? 'En una venta de mostrador, el stock y el dinero ya los movió la devolución del mostrador.'
          : 'Baja la cuenta por cobrar; lo que sobre queda como saldo a favor del cliente.'}
      </p>
      {concepto !== 2 && (
        <ul className="flex flex-col gap-2">
          {d.lineas
            .filter((l) => !porCantidad || l.devuelto < l.cantidad)
            .map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-3">
                <span className="min-w-0">
                  {l.nombre}
                  <span className="block text-xs text-zinc-500">
                    {porCantidad ? `Se pueden devolver ${formatoMiles(l.cantidad - l.devuelto)}` : `Base ${formatoCOP(l.base)}`}
                  </span>
                </span>
                <input
                  inputMode="numeric"
                  value={valores[l.id] ? (porCantidad ? valores[l.id] : formatoMiles(valores[l.id])) : ''}
                  onChange={(e) => {
                    const v = soloPesos(e.target.value) ?? 0
                    setValores({ ...valores, [l.id]: porCantidad ? Math.min(v, l.cantidad - l.devuelto) : Math.min(v, l.base) })
                  }}
                  placeholder={porCantidad ? 'Cant.' : 'Valor'}
                  aria-label={`${porCantidad ? 'Cantidad' : 'Valor'} de ${l.nombre}`}
                  className="w-28 rounded-md border border-zinc-300 px-2 py-1.5 text-right tabular-nums"
                />
              </li>
            ))}
        </ul>
      )}
      <Campo etiqueta="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} />
      {nota.isError && <Alerta tipo="error">{nota.error.message}</Alerta>}
      {nota.isSuccess && (
        <Alerta tipo={nota.data.estado === 'rechazada' ? 'error' : 'info'}>
          Nota {textoEstado[nota.data.estado].texto.toLowerCase()}.{' '}
          <Link to={`/facturacion/${nota.data.id}`} className="underline">
            Verla
          </Link>
        </Alerta>
      )}
      <div className="flex gap-2">
        <Boton
          disabled={concepto !== 2 && lineas.length === 0}
          cargando={nota.isPending}
          onClick={() => nota.mutate({ concepto, lineas, motivo }, { onSuccess: () => setValores({}) })}
        >
          Emitir nota crédito
        </Boton>
        <Boton variante="secundario" onClick={onCerrar}>
          Cerrar
        </Boton>
      </div>
    </Tarjeta>
  )
}

function NotaDebito({ d, onCerrar }: { d: DocumentoElectronico; onCerrar: () => void }) {
  const nota = useNota(d.id, 'debito')
  const [concepto, setConcepto] = useState(2)
  const [lineas, setLineas] = useState([{ nombre: '', valor: 0, iva_pct: 19 }])
  const [motivo, setMotivo] = useState('')
  return (
    <Tarjeta className="flex flex-col gap-3 p-4 text-sm">
      <h2 className="font-semibold">Nota débito</h2>
      <Selector etiqueta="Concepto" value={concepto} onChange={(e) => setConcepto(Number(e.target.value))}>
        {conceptosDebito.map((c) => (
          <option key={c.valor} value={c.valor}>
            {c.texto}
          </option>
        ))}
      </Selector>
      <p className="text-xs text-zinc-600">
        Queda como cuenta por cobrar: {d.forma_pago === 'credito' ? 'sube la de esta venta' : 'nace una nueva con el plazo del cliente'}.
      </p>
      {lineas.map((l, i) => (
        <div key={i} className="flex flex-wrap gap-2">
          <input value={l.nombre} onChange={(e) => setLineas(lineas.map((x, j) => (j === i ? { ...x, nombre: e.target.value } : x)))} placeholder="Concepto (ej.: flete)" aria-label="Concepto" className="min-w-40 flex-1 rounded-md border border-zinc-300 px-2 py-1.5" />
          <input
            inputMode="numeric"
            value={l.valor ? formatoMiles(l.valor) : ''}
            onChange={(e) => setLineas(lineas.map((x, j) => (j === i ? { ...x, valor: soloPesos(e.target.value) ?? 0 } : x)))}
            placeholder="Valor sin IVA"
            aria-label="Valor sin IVA"
            className="w-32 rounded-md border border-zinc-300 px-2 py-1.5 text-right"
          />
          <select value={l.iva_pct} onChange={(e) => setLineas(lineas.map((x, j) => (j === i ? { ...x, iva_pct: Number(e.target.value) } : x)))} aria-label="IVA" className="rounded-md border border-zinc-300 px-2 py-1.5">
            {[0, 5, 19].map((p) => (
              <option key={p} value={p}>
                IVA {p} %
              </option>
            ))}
          </select>
        </div>
      ))}
      <button onClick={() => setLineas([...lineas, { nombre: '', valor: 0, iva_pct: 19 }])} className="w-fit text-xs font-medium text-zinc-700 hover:underline">
        Agregar otro concepto
      </button>
      <Campo etiqueta="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} />
      {nota.isError && <Alerta tipo="error">{nota.error.message}</Alerta>}
      {nota.isSuccess && (
        <Alerta tipo={nota.data.estado === 'rechazada' ? 'error' : 'info'}>
          Nota {textoEstado[nota.data.estado].texto.toLowerCase()}.{' '}
          <Link to={`/facturacion/${nota.data.id}`} className="underline">
            Verla
          </Link>
        </Alerta>
      )}
      <div className="flex gap-2">
        <Boton
          disabled={lineas.some((l) => !l.nombre.trim() || l.valor <= 0)}
          cargando={nota.isPending}
          onClick={() => nota.mutate({ concepto, lineas, motivo })}
        >
          Emitir nota débito
        </Boton>
        <Boton variante="secundario" onClick={onCerrar}>
          Cerrar
        </Boton>
      </div>
    </Tarjeta>
  )
}

// Nota de ajuste al documento soporte (fase 8, D5): lo que mueve se aplica al emitirla.
function NotaAjuste({ d }: { d: DocumentoElectronico }) {
  const [abierta, setAbierta] = useState(false)
  const nota = useNotaAjuste(d.id)
  const bancarias = useCuentasBancarias()
  const cuentas = (bancarias.data?.items ?? []).filter((c) => c.activa && (c.sucursal_id === null || c.sucursal_id === d.sucursal_id))
  const [concepto, setConcepto] = useState(1)
  const [valores, setValores] = useState<Record<number, number>>({})
  const [motivo, setMotivo] = useState('')
  const [reintegro, setReintegro] = useState<'no' | 'efectivo' | 'transferencia'>('efectivo')
  const [cuenta, setCuenta] = useState<number | null>(null)
  if (!abierta) {
    return (
      <Boton variante="secundario" className="w-fit" onClick={() => setAbierta(true)}>
        Nota de ajuste
      </Boton>
    )
  }
  const porCantidad = concepto === 1
  const lineas = Object.entries(valores)
    .filter(([, v]) => v > 0)
    .map(([id, v]) => (porCantidad ? { detalle_id: Number(id), cantidad: v } : { detalle_id: Number(id), valor: v }))
  return (
    <Tarjeta className="flex flex-col gap-3 p-4 text-sm">
      <h2 className="font-semibold">Nota de ajuste</h2>
      <Selector etiqueta="Concepto" value={concepto} onChange={(e) => (setConcepto(Number(e.target.value)), setValores({}))}>
        {conceptosAjuste.map((c) => (
          <option key={c.valor} value={c.valor}>
            {c.texto}
          </option>
        ))}
      </Selector>
      <p className="text-xs text-zinc-600">
        {concepto === 2
          ? 'Anula todo lo que queda del documento soporte: la mercancía sale del inventario.'
          : concepto === 1
            ? 'La mercancía devuelta sale del inventario (si todavía está).'
            : 'Un valor sin IVA por línea. No mueve el inventario.'}
      </p>
      {concepto !== 2 && (
        <ul className="flex flex-col gap-2">
          {d.lineas
            .filter((l) => !porCantidad || l.devuelto < l.cantidad)
            .map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-3">
                <span className="min-w-0">
                  {l.nombre}
                  <span className="block text-xs text-zinc-500">
                    {porCantidad ? `Se pueden devolver ${formatoMiles(l.cantidad - l.devuelto)}` : `Base ${formatoCOP(l.base)}`}
                  </span>
                </span>
                <input
                  inputMode="numeric"
                  value={valores[l.id] ? (porCantidad ? valores[l.id] : formatoMiles(valores[l.id])) : ''}
                  onChange={(e) => {
                    const v = soloPesos(e.target.value) ?? 0
                    setValores({ ...valores, [l.id]: porCantidad ? Math.min(v, l.cantidad - l.devuelto) : Math.min(v, l.base) })
                  }}
                  placeholder={porCantidad ? 'Cant.' : 'Valor'}
                  aria-label={`${porCantidad ? 'Cantidad' : 'Valor'} de ${l.nombre}`}
                  className="w-28 rounded-md border border-zinc-300 px-2 py-1.5 text-right tabular-nums"
                />
              </li>
            ))}
        </ul>
      )}
      <Selector etiqueta="¿El vendedor devolvió el dinero?" value={reintegro} onChange={(e) => setReintegro(e.target.value as typeof reintegro)}>
        <option value="efectivo">Sí, en efectivo (entra a la caja)</option>
        <option value="transferencia">Sí, por transferencia</option>
        <option value="no">No devolvió dinero</option>
      </Selector>
      {reintegro === 'transferencia' && (
        <Selector etiqueta="Cuenta a la que entró" value={cuenta ?? ''} onChange={(e) => setCuenta(e.target.value ? Number(e.target.value) : null)}>
          <option value="">Elige la cuenta</option>
          {cuentas.map((c) => (
            <option key={c.id} value={c.id}>
              {c.banco} {c.numero}
            </option>
          ))}
        </Selector>
      )}
      <Campo etiqueta="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} />
      {nota.isError && <Alerta tipo="error">{nota.error.message}</Alerta>}
      {nota.isSuccess && (
        <Alerta tipo={nota.data.estado === 'rechazada' ? 'error' : 'info'}>
          Nota {textoEstado[nota.data.estado].texto.toLowerCase()}.{' '}
          <Link to={`/facturacion/${nota.data.id}`} className="underline">
            Verla
          </Link>
        </Alerta>
      )}
      <div className="flex gap-2">
        <Boton
          disabled={(concepto !== 2 && lineas.length === 0) || (reintegro === 'transferencia' && cuenta === null)}
          cargando={nota.isPending}
          onClick={() =>
            nota.mutate(
              {
                concepto: concepto as 1 | 2 | 3 | 4 | 5,
                lineas,
                motivo,
                reintegro: reintegro === 'no' ? null : { medio: reintegro, cuenta_bancaria_id: reintegro === 'transferencia' ? cuenta : null },
              },
              { onSuccess: () => setValores({}) },
            )
          }
        >
          Emitir nota de ajuste
        </Boton>
        <Boton variante="secundario" onClick={() => setAbierta(false)}>
          Cerrar
        </Boton>
      </div>
    </Tarjeta>
  )
}
