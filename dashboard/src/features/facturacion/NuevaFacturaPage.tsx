import { useState } from 'react'
import { ArrowLeft, FileText, Plus, Trash2 } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Insignia } from '@/components/ui/Insignia'
import { Selector } from '@/components/ui/Selector'
import { CamposPago } from '@/features/caja/CamposPago'
import { pagoInicial, pagosDe, type Pago } from '@/features/caja/pago'
import { soloPesos } from '@/features/caja/textos'
import { ClienteFactura } from '@/features/facturacion/ClienteFactura'
import { useFacturar, usePendientes, useUnidadesDian, useVistaPrevia, type NuevaFactura, type VistaPrevia } from '@/features/facturacion/api'
import { useVentaMostrador } from '@/features/mostrador/api'
import { useProductos } from '@/features/productos/api'
import { sucursalPorDefecto, useSucursalActual } from '@/features/sucursales/contexto'
import { formatoCOP, formatoMiles } from '@/lib/formato'

type Modo = 'pedidos' | 'directa'

// Nueva factura (docs/plan-fase6-7-facturacion.md): de pedidos (uno o varios del
// mismo cliente, completos o una parte), de una venta de mostrador o directa.
export function NuevaFacturaPage() {
  const [params] = useSearchParams()
  const subpedido = Number(params.get('subpedido')) || undefined
  const venta = Number(params.get('venta')) || undefined
  const [modo, setModo] = useState<Modo>('pedidos')

  return (
    <div className="mx-auto max-w-4xl">
      <Link to="/facturacion" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
        <ArrowLeft className="size-4" aria-hidden="true" /> Facturación
      </Link>
      <PageHeader titulo={venta ? 'Facturar venta de mostrador' : 'Nueva factura'} icono={FileText} />
      {venta ? (
        <DeVenta ventaId={venta} />
      ) : (
        <>
          {!subpedido && (
            <nav className="mb-4 flex gap-1" aria-label="Qué facturar">
              {(
                [
                  ['pedidos', 'Desde pedidos'],
                  ['directa', 'Factura directa'],
                ] as const
              ).map(([v, t]) => (
                <button
                  key={v}
                  onClick={() => setModo(v)}
                  aria-current={modo === v ? 'page' : undefined}
                  className={`rounded-lg px-3 py-1.5 text-sm ${modo === v ? 'bg-tinta font-semibold text-white' : 'border border-zinc-300 bg-white text-zinc-700'}`}
                >
                  {t}
                </button>
              ))}
            </nav>
          )}
          {subpedido || modo === 'pedidos' ? <DePedidos subpedido={subpedido} /> : <Directa />}
        </>
      )}
    </div>
  )
}

// Revisar (vista previa) y emitir: lo comparten los tres orígenes.
function Emitir({ cuerpo, listo, faltaPara }: { cuerpo: NuevaFactura; listo: boolean; faltaPara?: string }) {
  const navigate = useNavigate()
  const vista = useVistaPrevia()
  const facturar = useFacturar()
  const clave = JSON.stringify(cuerpo)
  const [revisado, setRevisado] = useState<string | null>(null)
  const v = revisado === clave ? vista.data : undefined

  return (
    <Tarjeta className="mt-4 flex flex-col gap-3 p-4 text-sm">
      {!listo && faltaPara && <p className="text-zinc-600">{faltaPara}</p>}
      {vista.isError && <Alerta tipo="error">{vista.error.message}</Alerta>}
      {v && <Resumen v={v} />}
      {facturar.isError && <Alerta tipo="error">{facturar.error.message}</Alerta>}
      <div className="flex flex-wrap gap-2">
        <Boton variante="secundario" disabled={!listo} cargando={vista.isPending} onClick={() => vista.mutate(cuerpo, { onSuccess: () => setRevisado(clave) })}>
          Revisar
        </Boton>
        <Boton
          disabled={!listo || !v || v.faltan.length > 0}
          cargando={facturar.isPending}
          onClick={() => facturar.mutate(cuerpo, { onSuccess: (d) => navigate(`/facturacion/${d.id}`, { replace: true }) })}
        >
          Emitir factura
        </Boton>
      </div>
      <p className="text-xs text-zinc-500">Revisa antes de emitir: una factura validada no se edita, se corrige con notas.</p>
    </Tarjeta>
  )
}

function Resumen({ v }: { v: VistaPrevia }) {
  return (
    <div className="flex flex-col gap-2">
      {v.ambiente === 'sandbox' && <Alerta tipo="aviso">Esta sucursal factura en sandbox: la factura es de prueba, no va a la DIAN.</Alerta>}
      {v.faltan.length > 0 && <Alerta tipo="error">Al cliente le faltan datos para facturar: {v.faltan.join(', ')}.</Alerta>}
      <p>
        <span className="font-semibold">{v.cliente.razon_social}</span> · {v.forma_pago === 'credito' ? 'A crédito' : 'De contado'}
      </p>
      <table className="w-full text-left">
        <thead className="text-xs text-zinc-600">
          <tr>
            <th className="py-1 font-medium">Producto</th>
            <th className="py-1 text-right font-medium">Cant.</th>
            <th className="py-1 text-right font-medium">Precio</th>
            <th className="py-1 text-right font-medium">Desc.</th>
            <th className="py-1 text-right font-medium">Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">
          {v.lineas.map((l, i) => (
            <tr key={i}>
              <td className="py-1">
                {l.nombre}
                <span className="block text-xs text-zinc-500">
                  {l.codigo} · {l.unidad} · IVA {l.iva_pct} %
                </span>
              </td>
              <td className="py-1 text-right tabular-nums">{formatoMiles(l.cantidad)}</td>
              <td className="py-1 text-right tabular-nums">{formatoCOP(l.precio)}</td>
              <td className="py-1 text-right tabular-nums">{l.descuento > 0 ? `−${formatoCOP(l.descuento)}` : '—'}</td>
              <td className="py-1 text-right tabular-nums">{formatoCOP(l.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="flex flex-col items-end gap-0.5">
        <div className="flex gap-6">
          <dt className="text-zinc-600">Subtotal</dt>
          <dd className="w-28 text-right tabular-nums">{formatoCOP(v.subtotal)}</dd>
        </div>
        {v.descuento > 0 && (
          <div className="flex gap-6">
            <dt className="text-zinc-600">Descuento</dt>
            <dd className="w-28 text-right tabular-nums">−{formatoCOP(v.descuento)}</dd>
          </div>
        )}
        <div className="flex gap-6">
          <dt className="text-zinc-600">IVA</dt>
          <dd className="w-28 text-right tabular-nums">{formatoCOP(v.iva)}</dd>
        </div>
        <div className="flex gap-6 font-semibold">
          <dt>Total</dt>
          <dd className="w-28 text-right tabular-nums">{formatoCOP(v.total)}</dd>
        </div>
      </dl>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Desde pedidos
// ---------------------------------------------------------------------------

function DePedidos({ subpedido }: { subpedido?: number }) {
  const inicial = usePendientes({ subpedido }, subpedido !== undefined)
  // Con un pedido elegido: su cliente y sus líneas pendientes ya marcadas, hasta que se cambien.
  const delPedido = inicial.data?.items[0]
  const [clienteElegido, setCliente] = useState<number | null | undefined>(undefined)
  const cliente = clienteElegido === undefined ? (delPedido?.cliente_id ?? null) : clienteElegido
  const pendientes = usePendientes({ cliente: cliente ?? undefined }, cliente !== null)
  const [cantidadesElegidas, setCantidades] = useState<Record<number, number> | null>(null)
  const cantidades = cantidadesElegidas ?? Object.fromEntries((delPedido?.lineas ?? []).map((l) => [l.detalle_id, l.pendiente]))
  const [medio, setMedio] = useState<'efectivo' | 'transferencia'>('efectivo')

  const pedidos = pendientes.data?.items ?? []
  const elegidas = Object.entries(cantidades).filter(([, c]) => c > 0)
  const contado = pedidos.some((p) => elegidas.some(([id]) => p.lineas.some((l) => l.detalle_id === Number(id))) && p.forma_pago !== 'credito')

  if (subpedido && inicial.isSuccess && inicial.data.items.length === 0) {
    return <Alerta tipo="info">Este pedido no tiene nada pendiente por facturar.</Alerta>
  }
  return (
    <>
      <Tarjeta className="p-4">
        <h2 className="mb-2 text-sm font-semibold">Cliente</h2>
        <ClienteFactura clienteId={cliente} onCambiar={(id) => (setCliente(id), setCantidades({}))} />
      </Tarjeta>
      {cliente !== null && (
        <Tarjeta className="mt-4 overflow-hidden">
          <h2 className="border-b border-zinc-200 px-4 py-3 text-sm font-semibold">Pedidos con algo por facturar</h2>
          {pendientes.isSuccess && pedidos.length === 0 && <p className="px-4 py-6 text-sm text-zinc-600">Este cliente no tiene pedidos por facturar.</p>}
          {pedidos.map((p) => (
            <div key={p.subpedido_id} className="border-b border-zinc-100 px-4 py-3 text-sm last:border-0">
              <p className="mb-2 flex flex-wrap items-center gap-2 font-medium">
                <Link to={`/pedidos/${p.subpedido_id}`} className="hover:underline">
                  Pedido #{p.pedido_id}
                </Link>
                <Insignia>{p.estado === 'entregado' ? 'Entregado' : 'Confirmado'}</Insignia>
                <Insignia tono={p.forma_pago === 'credito' ? 'amarillo' : 'gris'}>{p.forma_pago === 'credito' ? 'Crédito' : 'Contado'}</Insignia>
              </p>
              <ul className="flex flex-col gap-1.5">
                {p.lineas
                  .filter((l) => l.pendiente > 0)
                  .map((l) => (
                    <li key={l.detalle_id} className="flex items-center justify-between gap-3">
                      <span className="min-w-0">
                        {l.nombre}
                        <span className="block text-xs text-zinc-500">
                          Pendiente {formatoMiles(l.pendiente)} de {formatoMiles(l.cantidad)} · {formatoCOP(l.precio)} + IVA {l.iva_pct} %
                        </span>
                      </span>
                      <input
                        inputMode="numeric"
                        value={cantidades[l.detalle_id] || ''}
                        onChange={(e) => setCantidades({ ...cantidades, [l.detalle_id]: Math.min(soloPesos(e.target.value) ?? 0, l.pendiente) })}
                        placeholder="0"
                        aria-label={`Cantidad a facturar de ${l.nombre}`}
                        className="w-20 rounded-md border border-zinc-300 px-2 py-1.5 text-right tabular-nums"
                      />
                    </li>
                  ))}
              </ul>
              <button
                onClick={() => setCantidades({ ...cantidades, ...Object.fromEntries(p.lineas.map((l) => [l.detalle_id, l.pendiente])) })}
                className="mt-2 text-xs font-medium text-zinc-700 hover:underline"
              >
                Todo lo pendiente
              </button>
            </div>
          ))}
        </Tarjeta>
      )}
      {contado && (
        <Tarjeta className="mt-4 p-4">
          <Selector etiqueta="Medio de pago (contado)" value={medio} onChange={(e) => setMedio(e.target.value as 'efectivo' | 'transferencia')}>
            <option value="efectivo">Efectivo</option>
            <option value="transferencia">Transferencia</option>
          </Selector>
        </Tarjeta>
      )}
      <Emitir
        cuerpo={{ pedido: elegidas.map(([id, c]) => ({ detalle_id: Number(id), cantidad: c })), medio }}
        listo={elegidas.length > 0}
        faltaPara="Elige qué líneas y cuántas unidades facturar."
      />
    </>
  )
}

// ---------------------------------------------------------------------------
// Desde una venta de mostrador
// ---------------------------------------------------------------------------

function DeVenta({ ventaId }: { ventaId: number }) {
  const venta = useVentaMostrador(ventaId)
  const v = venta.data
  // El cliente de la venta, si tenía, hasta que se cambie.
  const [clienteElegido, setCliente] = useState<number | null | undefined>(undefined)
  const cliente = clienteElegido === undefined ? (v?.cliente_id ?? null) : clienteElegido
  if (!v) return <div className="h-32 animate-pulse rounded-xl bg-white" />
  if (v.factura) {
    return (
      <Alerta tipo="info">
        Esta venta ya tiene factura. <Link to={`/facturacion/${v.factura.id}`} className="font-medium underline">Verla</Link>
      </Alerta>
    )
  }
  return (
    <>
      <Tarjeta className="p-4 text-sm">
        <p className="mb-3">
          Venta <span className="font-semibold">{v.numero}</span> · {formatoCOP(v.total - v.devuelto)}
        </p>
        <h2 className="mb-2 font-semibold">Cliente de la factura</h2>
        <ClienteFactura clienteId={cliente} onCambiar={setCliente} sucursalId={v.sucursal_id} />
      </Tarjeta>
      <Emitir cuerpo={{ venta_mostrador_id: ventaId, cliente_id: cliente }} listo={cliente !== null} faltaPara="Elige el cliente o regístralo." />
    </>
  )
}

// ---------------------------------------------------------------------------
// Directa: productos de la sucursal y conceptos libres
// ---------------------------------------------------------------------------

type LineaDirecta = { producto_id: number | null; nombre: string; unidad: string; cantidad: number; precio: number | null; iva_pct: number; precio_lista: number | null }

function Directa() {
  const ctx = useSucursalActual()
  const sucursal = sucursalPorDefecto(ctx)
  const [cliente, setCliente] = useState<number | null>(null)
  const [lineas, setLineas] = useState<LineaDirecta[]>([])
  const [credito, setCredito] = useState(false)
  const [pago, setPago] = useState<Pago>(pagoInicial)
  const unidades = useUnidadesDian()
  const total = lineas.reduce((a, l) => {
    const base = (l.precio ?? 0) * l.cantidad
    return a + base + Math.round((base * l.iva_pct) / 100)
  }, 0)
  const pagos = credito ? null : pagosDe(pago, total)

  const cuerpo: NuevaFactura = {
    sucursal_id: sucursal ?? null,
    cliente_id: cliente,
    forma_pago: credito ? 'credito' : 'contado',
    directa: lineas.map((l) =>
      l.producto_id
        ? { producto_id: l.producto_id, cantidad: l.cantidad, precio: l.precio === l.precio_lista ? null : l.precio }
        : { nombre: l.nombre, unidad: l.unidad, cantidad: l.cantidad, precio: l.precio, iva_pct: l.iva_pct },
    ),
    pagos: pagos && 'pagos' in pagos ? pagos.pagos : [],
  }
  const cambiar = (i: number, c: Partial<LineaDirecta>) => setLineas((ls) => ls.map((l, j) => (j === i ? { ...l, ...c } : l)))

  return (
    <>
      <Tarjeta className="p-4">
        <h2 className="mb-2 text-sm font-semibold">Cliente</h2>
        <ClienteFactura clienteId={cliente} onCambiar={setCliente} sucursalId={sucursal} />
      </Tarjeta>
      <Tarjeta className="mt-4 p-4 text-sm">
        <h2 className="mb-2 font-semibold">Qué se factura</h2>
        <p className="mb-3 text-xs text-zinc-500">Los productos descuentan el stock de la sucursal. Los conceptos libres (fletes, servicios) no.</p>
        <ul className="mb-3 flex flex-col gap-2">
          {lineas.map((l, i) => (
            <li key={i} className="flex flex-wrap items-end gap-2 border-b border-zinc-100 pb-2">
              {l.producto_id ? (
                <span className="min-w-40 flex-1 font-medium">{l.nombre}</span>
              ) : (
                <input value={l.nombre} onChange={(e) => cambiar(i, { nombre: e.target.value })} placeholder="Concepto" aria-label="Concepto" className="min-w-40 flex-1 rounded-md border border-zinc-300 px-2 py-1.5" />
              )}
              <input inputMode="numeric" value={l.cantidad || ''} onChange={(e) => cambiar(i, { cantidad: Math.min(soloPesos(e.target.value) ?? 0, 100000) })} aria-label="Cantidad" className="w-16 rounded-md border border-zinc-300 px-2 py-1.5 text-right" />
              <input inputMode="numeric" value={l.precio === null ? '' : formatoMiles(l.precio)} onChange={(e) => cambiar(i, { precio: soloPesos(e.target.value) })} placeholder="Precio sin IVA" aria-label="Precio sin IVA" className="w-32 rounded-md border border-zinc-300 px-2 py-1.5 text-right" />
              {!l.producto_id && (
                <>
                  <select value={l.iva_pct} onChange={(e) => cambiar(i, { iva_pct: Number(e.target.value) })} aria-label="IVA" className="rounded-md border border-zinc-300 px-2 py-1.5">
                    {[0, 5, 19].map((p) => (
                      <option key={p} value={p}>
                        IVA {p} %
                      </option>
                    ))}
                  </select>
                  <select value={l.unidad} onChange={(e) => cambiar(i, { unidad: e.target.value })} aria-label="Unidad" className="rounded-md border border-zinc-300 px-2 py-1.5">
                    {unidades.data?.items.map((u) => (
                      <option key={u.codigo} value={u.codigo}>
                        {u.nombre}
                      </option>
                    ))}
                  </select>
                </>
              )}
              <button onClick={() => setLineas((ls) => ls.filter((_, j) => j !== i))} className="rounded-md p-1.5 text-zinc-500 hover:text-red-700" aria-label="Quitar">
                <Trash2 className="size-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-start gap-3">
          <BuscarProducto
            sucursal={sucursal}
            onElegir={(p) => setLineas((ls) => [...ls, { producto_id: p.id, nombre: p.nombre, unidad: '94', cantidad: 1, precio: p.precio, precio_lista: p.precio, iva_pct: p.iva_pct }])}
          />
          <Boton variante="secundario" onClick={() => setLineas((ls) => [...ls, { producto_id: null, nombre: '', unidad: '94', cantidad: 1, precio: null, precio_lista: null, iva_pct: 19 }])}>
            <Plus className="mr-1 size-4" aria-hidden="true" /> Concepto libre
          </Boton>
        </div>
        <p className="mt-3 text-right font-semibold tabular-nums">Total con IVA: {formatoCOP(total)}</p>
      </Tarjeta>
      <Tarjeta className="mt-4 flex flex-col gap-3 p-4 text-sm">
        <Selector etiqueta="Forma de pago" value={credito ? 'credito' : 'contado'} onChange={(e) => setCredito(e.target.value === 'credito')}>
          <option value="contado">De contado (entra a la caja)</option>
          <option value="credito">A crédito (cuenta por cobrar con el plazo del cliente)</option>
        </Selector>
        {!credito && total > 0 && <CamposPago total={total} sucursalId={sucursal} valor={pago} onCambiar={setPago} />}
      </Tarjeta>
      <Emitir
        cuerpo={cuerpo}
        listo={cliente !== null && lineas.length > 0 && lineas.every((l) => l.cantidad > 0 && l.precio !== null && (l.producto_id || l.nombre.trim())) && (credito || (pagos !== null && 'pagos' in pagos))}
        faltaPara={pagos && 'error' in pagos ? pagos.error : 'Elige el cliente y agrega lo que se factura.'}
      />
    </>
  )
}

export function BuscarProducto({ sucursal, onElegir }: { sucursal?: number; onElegir: (p: { id: number; nombre: string; precio: number | null; iva_pct: number }) => void }) {
  const [q, setQ] = useState('')
  const productos = useProductos({ q: q.trim(), sucursal, estado: 'activo' }, { habilitado: q.trim().length > 0 })
  const items = q.trim() ? (productos.data?.items ?? []).slice(0, 6) : []
  return (
    <div className="relative min-w-60 flex-1">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Agregar producto (nombre o SKU)" aria-label="Agregar producto" className="w-full rounded-md border border-zinc-300 px-3 py-2" />
      {items.length > 0 && (
        <ul className="absolute inset-x-0 top-full z-10 mt-1 rounded-lg border border-zinc-200 bg-white py-1 shadow-lg">
          {items.map((p) => (
            <li key={p.id}>
              <button
                onClick={() => {
                  onElegir({ id: p.id, nombre: p.nombre, precio: p.precio, iva_pct: p.iva_pct })
                  setQ('')
                }}
                className="flex w-full justify-between gap-3 px-3 py-1.5 text-left hover:bg-zinc-50"
              >
                <span>
                  {p.nombre} <span className="text-xs text-zinc-500">{p.sku}</span>
                </span>
                <span className="tabular-nums">{p.precio === null ? 'Sin precio' : formatoCOP(p.precio)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
