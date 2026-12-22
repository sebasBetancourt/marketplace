import { useState } from 'react'
import { ArrowLeft, Plus, Search, ShoppingBag, Trash2, UserPlus } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { Insignia } from '@/components/ui/Insignia'
import { Selector } from '@/components/ui/Selector'
import { useCategoriasEgreso } from '@/features/caja/api'
import { soloPesos } from '@/features/caja/textos'
import { useCuentasBancarias } from '@/features/cartera/api'
import { useRegistrarCompra, useTercero, useTerceros, useVistaPreviaCompra, type CompraPrevia, type NuevaCompra, type SoporteCompra } from '@/features/compras/api'
import { FormularioTercero } from '@/features/compras/FormularioTercero'
import { leerTarifa, retenciones as tiposRetencion } from '@/features/compras/textos'
import { BuscarProducto } from '@/features/facturacion/NuevaFacturaPage'
import { sucursalPorDefecto, useSucursalActual } from '@/features/sucursales/contexto'
import { formatoCOP, formatoMiles } from '@/lib/formato'

type Linea = {
  producto_id: number | null
  categoria_id: number | null
  nombre: string
  deducible: boolean
  cantidad: number
  precio: number | null
  iva_pct: number
}

const campoChico = 'rounded-md border border-zinc-300 px-2 py-1.5'

// Registrar una compra (fase 8): la mercancía entra al inventario con su costo,
// el pago sale de la caja como egreso y, si el vendedor no factura, se emite el
// documento soporte.
export function NuevaCompraPage() {
  const navigate = useNavigate()
  const ctx = useSucursalActual()
  const sucursal = sucursalPorDefecto(ctx)
  const [tercero, setTercero] = useState<number | null>(null)
  const [soporte, setSoporte] = useState<SoporteCompra>('factura_proveedor')
  const [numero, setNumero] = useState('')
  const [archivo, setArchivo] = useState<File | null>(null)
  const [lineas, setLineas] = useState<Linea[]>([])
  const [rets, setRets] = useState<Record<string, string>>({})
  const [medio, setMedio] = useState<'efectivo' | 'transferencia'>('efectivo')
  const [cuenta, setCuenta] = useState<number | null>(null)
  const [observacion, setObservacion] = useState('')
  const categorias = useCategoriasEgreso()
  const bancarias = useCuentasBancarias()
  const cuentas = (bancarias.data?.items ?? []).filter((c) => c.activa && (c.sucursal_id === null || c.sucursal_id === sucursal))
  const previa = useVistaPreviaCompra()
  const registrar = useRegistrarCompra()

  const retenciones = Object.entries(rets)
    .map(([codigo, t]) => ({ codigo: codigo as '05' | '06' | '07', tarifa: leerTarifa(t) }))
    .filter((r): r is { codigo: '05' | '06' | '07'; tarifa: number } => r.tarifa !== null)
  const cuerpo: NuevaCompra = {
    sucursal_id: sucursal ?? null,
    tercero_id: tercero ?? 0,
    soporte,
    numero_factura_proveedor: soporte === 'factura_proveedor' ? numero : undefined,
    lineas: lineas.map((l) =>
      l.producto_id
        ? { producto_id: l.producto_id, cantidad: l.cantidad, precio: l.precio ?? 0, iva_pct: l.iva_pct as 0 | 5 | 19 }
        : { categoria_id: l.categoria_id, nombre: l.nombre, deducible: l.deducible, cantidad: l.cantidad, precio: l.precio ?? 0, iva_pct: l.iva_pct as 0 | 5 | 19 },
    ),
    retenciones,
    medio,
    cuenta_bancaria_id: medio === 'transferencia' ? cuenta : null,
    observacion,
  }
  const total = lineas.reduce((a, l) => {
    const base = (l.precio ?? 0) * l.cantidad
    return a + base + Math.round((base * l.iva_pct) / 100)
  }, 0)
  const listo =
    tercero !== null &&
    lineas.length > 0 &&
    lineas.every((l) => l.cantidad > 0 && l.precio !== null && (l.producto_id || (l.categoria_id && l.nombre.trim()))) &&
    (soporte === 'documento_soporte' || numero.trim() !== '') &&
    (medio === 'efectivo' || cuenta !== null)
  const cambiar = (i: number, c: Partial<Linea>) => setLineas((ls) => ls.map((l, j) => (j === i ? { ...l, ...c } : l)))
  const categoriasActivas = (categorias.data?.items ?? []).filter((c) => c.activa)

  return (
    <div className="mx-auto max-w-4xl">
      <Link to="/compras" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
        <ArrowLeft className="size-4" aria-hidden="true" /> Compras
      </Link>
      <PageHeader titulo="Registrar compra" icono={ShoppingBag} />
      <div className="flex flex-col gap-4">
        <Tarjeta className="p-4">
          <h2 className="mb-2 text-sm font-semibold">A quién le compraste</h2>
          <ElegirTercero id={tercero} onCambiar={setTercero} />
        </Tarjeta>

        <Tarjeta className="flex flex-col gap-3 p-4 text-sm">
          <h2 className="font-semibold">Soporte</h2>
          <fieldset className="grid gap-2 sm:grid-cols-2">
            <legend className="sr-only">Soporte de la compra</legend>
            {(
              [
                ['factura_proveedor', 'El vendedor me dio factura', 'Registras su número y, si quieres, adjuntas el archivo.'],
                ['documento_soporte', 'Emitir documento soporte', 'El vendedor no factura: se emite ante la DIAN con la fecha de hoy.'],
              ] as const
            ).map(([valor, titulo, ayuda]) => (
              <label key={valor} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 ${soporte === valor ? 'border-tinta bg-zinc-50' : 'border-zinc-200'}`}>
                <input type="radio" name="soporte" checked={soporte === valor} onChange={() => setSoporte(valor)} className="mt-0.5 size-4 accent-tinta" />
                <span>
                  <span className="font-medium">{titulo}</span>
                  <span className="block text-xs text-zinc-500">{ayuda}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {soporte === 'factura_proveedor' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo etiqueta="Número de la factura" value={numero} onChange={(e) => setNumero(e.target.value)} maxLength={60} />
              <label className="flex flex-col gap-1">
                <span className="font-medium text-zinc-800">Archivo de la factura (opcional)</span>
                <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} className="text-sm" />
                <span className="text-xs text-zinc-500">Foto o PDF de hasta 10 MB. Queda privado.</span>
              </label>
            </div>
          )}
        </Tarjeta>

        <Tarjeta className="p-4 text-sm">
          <h2 className="mb-2 font-semibold">Qué compraste</h2>
          <p className="mb-3 text-xs text-zinc-500">La mercancía entra al inventario con su costo (sin IVA). Los gastos y servicios van con su categoría de egreso.</p>
          <ul className="mb-3 flex flex-col gap-2">
            {lineas.map((l, i) => (
              <li key={i} className="flex flex-wrap items-end gap-2 border-b border-zinc-100 pb-2">
                {l.producto_id ? (
                  <span className="min-w-40 flex-1 font-medium">{l.nombre}</span>
                ) : (
                  <>
                    <input value={l.nombre} onChange={(e) => cambiar(i, { nombre: e.target.value })} placeholder="Concepto (ej.: flete)" aria-label="Concepto" className={`min-w-40 flex-1 ${campoChico}`} />
                    <select value={l.categoria_id ?? ''} onChange={(e) => cambiar(i, { categoria_id: e.target.value ? Number(e.target.value) : null })} aria-label="Categoría" className={campoChico}>
                      <option value="">Categoría</option>
                      {categoriasActivas.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nombre}
                        </option>
                      ))}
                    </select>
                    <label className="flex items-center gap-1 text-xs">
                      <input type="checkbox" checked={l.deducible} onChange={(e) => cambiar(i, { deducible: e.target.checked })} className="size-4 accent-tinta" /> Deducible
                    </label>
                  </>
                )}
                <input inputMode="numeric" value={l.cantidad || ''} onChange={(e) => cambiar(i, { cantidad: Math.min(soloPesos(e.target.value) ?? 0, 100000) })} aria-label="Cantidad" className={`w-16 text-right ${campoChico}`} />
                <input inputMode="numeric" value={l.precio === null ? '' : formatoMiles(l.precio)} onChange={(e) => cambiar(i, { precio: soloPesos(e.target.value) })} placeholder="Costo sin IVA" aria-label="Costo unitario sin IVA" className={`w-32 text-right ${campoChico}`} />
                <select value={l.iva_pct} onChange={(e) => cambiar(i, { iva_pct: Number(e.target.value) })} aria-label="IVA" className={campoChico}>
                  {[0, 5, 19].map((p) => (
                    <option key={p} value={p}>
                      IVA {p} %
                    </option>
                  ))}
                </select>
                <button onClick={() => setLineas((ls) => ls.filter((_, j) => j !== i))} className="rounded-md p-1.5 text-zinc-500 hover:text-red-700" aria-label="Quitar">
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-start gap-3">
            <BuscarProducto
              sucursal={sucursal}
              onElegir={(p) => setLineas((ls) => (ls.some((l) => l.producto_id === p.id) ? ls : [...ls, { producto_id: p.id, categoria_id: null, nombre: p.nombre, deducible: true, cantidad: 1, precio: null, iva_pct: p.iva_pct }]))}
            />
            <Boton variante="secundario" onClick={() => setLineas((ls) => [...ls, { producto_id: null, categoria_id: null, nombre: '', deducible: true, cantidad: 1, precio: null, iva_pct: 0 }])}>
              <Plus className="mr-1 size-4" aria-hidden="true" /> Gasto o servicio
            </Boton>
          </div>
          <p className="mt-3 text-right font-semibold tabular-nums">Total con IVA: {formatoCOP(total)}</p>
        </Tarjeta>

        <Tarjeta className="flex flex-col gap-3 p-4 text-sm">
          <h2 className="font-semibold">Retenciones (opcional)</h2>
          <p className="-mt-2 text-xs text-zinc-500">Las que le practicas al vendedor. Se descuentan de lo que le pagas.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {tiposRetencion.map((r) => (
              <label key={r.codigo} className="flex flex-col gap-1">
                <span className="font-medium text-zinc-800">{r.texto}</span>
                <span className="flex items-center rounded-md border border-zinc-300 bg-white px-2">
                  <input
                    inputMode="decimal"
                    value={rets[r.codigo] ?? ''}
                    onChange={(e) => setRets({ ...rets, [r.codigo]: e.target.value.replace(/[^\d.,]/g, '') })}
                    placeholder="0"
                    aria-label={`Tarifa de ${r.texto}`}
                    className="w-full bg-transparent py-1.5 text-right outline-none"
                  />
                  <span className="pl-1 text-zinc-500">%</span>
                </span>
                <span className="text-xs text-zinc-500">{r.ayuda}</span>
              </label>
            ))}
          </div>
        </Tarjeta>

        <Tarjeta className="grid gap-3 p-4 text-sm sm:grid-cols-2">
          <Selector etiqueta="Cómo pagaste (de contado)" value={medio} onChange={(e) => setMedio(e.target.value as typeof medio)}>
            <option value="efectivo">Efectivo (sale de la caja)</option>
            <option value="transferencia">Transferencia</option>
          </Selector>
          {medio === 'transferencia' && (
            <Selector etiqueta="Cuenta de la que salió" value={cuenta ?? ''} onChange={(e) => setCuenta(e.target.value ? Number(e.target.value) : null)}>
              <option value="">Elige la cuenta</option>
              {cuentas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.banco} {c.numero}
                </option>
              ))}
            </Selector>
          )}
          <div className="sm:col-span-2">
            <Campo etiqueta="Observación (opcional)" value={observacion} onChange={(e) => setObservacion(e.target.value)} maxLength={500} />
          </div>
        </Tarjeta>

        <Tarjeta className="flex flex-col gap-3 p-4 text-sm">
          {previa.data && <Resumen p={previa.data} documento={soporte === 'documento_soporte'} />}
          {previa.isError && <Alerta tipo="error">{previa.error.message}</Alerta>}
          {registrar.isError && <Alerta tipo="error">{registrar.error.message}</Alerta>}
          {!listo && <p className="text-zinc-600">Elige a quién le compraste, agrega lo que compraste y cómo pagaste.</p>}
          <div className="flex flex-wrap gap-2">
            <Boton variante="secundario" disabled={!listo} cargando={previa.isPending} onClick={() => previa.mutate(cuerpo)}>
              Revisar
            </Boton>
            <Boton
              disabled={!listo}
              cargando={registrar.isPending}
              onClick={() => registrar.mutate({ datos: cuerpo, archivo: soporte === 'factura_proveedor' ? archivo : null }, { onSuccess: (c) => navigate(`/compras/${c.id}`) })}
            >
              {soporte === 'documento_soporte' ? 'Registrar y emitir documento soporte' : 'Registrar compra'}
            </Boton>
          </div>
        </Tarjeta>
      </div>
    </div>
  )
}

function Resumen({ p, documento }: { p: CompraPrevia; documento: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      {documento && p.ambiente === 'sandbox' && <Alerta tipo="aviso">Esta sucursal emite en sandbox: el documento soporte es de prueba.</Alerta>}
      {p.faltan.length > 0 && <Alerta tipo="aviso">Al vendedor le faltan datos para el documento soporte: {p.faltan.join(', ')}.</Alerta>}
      <dl className="flex flex-col items-end gap-0.5">
        {(
          [
            ['Subtotal', p.subtotal],
            ['IVA', p.iva],
            ['Total', p.total],
            ['Retenciones', -p.retenciones],
          ] as const
        )
          .filter(([t, v]) => t !== 'Retenciones' || v !== 0)
          .map(([t, v]) => (
            <div key={t} className="flex gap-6">
              <dt className="text-zinc-600">{t}</dt>
              <dd className="w-28 text-right tabular-nums">{v < 0 ? `−${formatoCOP(-v)}` : formatoCOP(v)}</dd>
            </div>
          ))}
        <div className="flex gap-6 font-semibold">
          <dt>Sale de la caja</dt>
          <dd className="w-28 text-right tabular-nums">{formatoCOP(p.pagado)}</dd>
        </div>
      </dl>
    </div>
  )
}

function ElegirTercero({ id, onCambiar }: { id: number | null; onCambiar: (id: number | null) => void }) {
  const [q, setQ] = useState('')
  const [nuevo, setNuevo] = useState(false)
  const elegido = useTercero(id ?? undefined)
  const terceros = useTerceros({ q: q.trim() }, q.trim().length > 0)
  if (id) {
    const t = elegido.data
    if (!t) return <div className="h-12 animate-pulse rounded-lg bg-zinc-100" aria-label="Cargando tercero" />
    return (
      <div className="flex items-center justify-between gap-2 text-sm">
        <span>
          <Link to={`/compras/terceros/${t.id}`} className="font-semibold hover:underline">
            {t.razon_social}
          </Link>
          <span className="block text-xs text-zinc-500">
            {t.tipo_documento === '31' ? 'NIT' : 'Doc.'} {t.numero}
            {t.dv !== null && `-${t.dv}`}
            {!t.municipio_codigo && (
              <>
                {' '}
                · <Insignia tono="amarillo">Sin municipio</Insignia>
              </>
            )}
          </span>
        </span>
        <button onClick={() => onCambiar(null)} className="text-xs font-medium text-zinc-600 hover:underline">
          Cambiar
        </button>
      </div>
    )
  }
  if (nuevo) return <FormularioTercero onGuardado={(t) => (setNuevo(false), onCambiar(t.id))} onCancelar={() => setNuevo(false)} />
  const opciones = q.trim() ? (terceros.data?.items ?? []).slice(0, 8) : []
  return (
    <div className="flex flex-col gap-2 text-sm">
      <label className="flex items-center gap-2 rounded-lg border border-zinc-300 px-2.5 py-2 focus-within:border-marca-texto focus-within:ring-2 focus-within:ring-marca/50">
        <Search className="size-4 text-zinc-500" aria-hidden="true" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre o documento" aria-label="Buscar tercero" className="w-full bg-transparent outline-none" />
      </label>
      {opciones.length > 0 && (
        <ul className="divide-y divide-zinc-100 rounded-lg border border-zinc-200">
          {opciones.map((t) => (
            <li key={t.id}>
              <button onClick={() => onCambiar(t.id)} className="w-full px-3 py-2 text-left hover:bg-zinc-50">
                {t.razon_social} <span className="text-xs text-zinc-500">· {t.numero}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {q.trim() && terceros.isSuccess && opciones.length === 0 && <p className="text-zinc-600">Ningún tercero coincide.</p>}
      <button onClick={() => setNuevo(true)} className="inline-flex w-fit items-center gap-1.5 font-medium text-zinc-700 hover:underline">
        <UserPlus className="size-4" aria-hidden="true" /> Registrar un tercero nuevo
      </button>
    </div>
  )
}
