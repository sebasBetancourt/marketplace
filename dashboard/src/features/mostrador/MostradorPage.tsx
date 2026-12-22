import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ReceiptText, Search, Store, Trash2, TriangleAlert } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta, puede } from '@/features/auth/permisos'
import { AbrirCaja } from '@/features/caja/AbrirCaja'
import { useResumenCaja, useSucursalCaja } from '@/features/caja/api'
import { CamposPago } from '@/features/caja/CamposPago'
import { enEfectivo, pagoInicial, pagosDe, type Pago } from '@/features/caja/pago'
import { soloPesos } from '@/features/caja/textos'
import { useClientes } from '@/features/clientes/api'
import { useBuscarMostrador, useVender, type ProductoMostrador } from '@/features/mostrador/api'
import { formatoCOP, formatoMiles } from '@/lib/formato'

type Linea = { producto: ProductoMostrador; cantidad: number; precio: number | null }

// Total estimado de una línea, con la regla de la API (IVA por línea, redondeado).
// El definitivo lo calcula la API al guardar.
function totalLinea(l: Linea) {
  if (l.precio === null) return null
  const base = l.precio * l.cantidad
  return base + Math.round((base * l.producto.iva_pct) / 100)
}

// Mostrador (docs/plan-fase5-mostrador-caja.md, sección 3): buscar, agregar y
// cobrar con el teclado. Siempre de contado y sin bonos.
export function MostradorPage() {
  const usuario = useUsuario()
  const caja = useResumenCaja()
  const { id: sucursalId, nombre, varias } = useSucursalCaja()
  const turno = caja.data?.turno
  const vende = gestionaEnCuenta(usuario, 'mostrador:vender')

  const acciones = (
    <Link
      to="/mostrador/ventas"
      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm font-medium text-zinc-800 shadow-xs hover:bg-zinc-50"
    >
      <ReceiptText className="size-4" aria-hidden="true" /> Ventas
    </Link>
  )
  const titulo = varias ? `Mostrador · ${nombre}` : 'Mostrador'

  if (caja.isError) return <Alerta tipo="error">No pudimos cargar la caja. {caja.error.message}</Alerta>
  if (!caja.data) return <div className="h-64 animate-pulse rounded-xl bg-white" aria-label="Cargando" />
  if (!turno?.abierto) {
    return (
      <>
        <PageHeader titulo={titulo} icono={Store} acciones={acciones} />
        <AbrirCaja
          sugerida={caja.data.base_sugerida}
          puede={vende}
          mensaje="Para vender en el mostrador, abre primero la caja de la sucursal: el dinero de cada venta entra en ella."
        />
      </>
    )
  }
  if (!vende) {
    return (
      <>
        <PageHeader titulo={titulo} icono={Store} acciones={acciones} />
        <Alerta tipo="info">Puedes ver las ventas, pero no vender. Pídele al dueño el permiso de Mostrador (gestionar).</Alerta>
      </>
    )
  }
  return (
    <>
      <PageHeader titulo={titulo} icono={Store} acciones={acciones} />
      <Venta key={sucursalId} sucursalId={sucursalId} verClientes={puede(usuario, 'clientes:ver')} />
    </>
  )
}

function Venta({ sucursalId, verClientes }: { sucursalId?: number; verClientes: boolean }) {
  const navigate = useNavigate()
  const vender = useVender()
  const [lineas, setLineas] = useState<Linea[]>([])
  const [cliente, setCliente] = useState<{ id: number; nombre: string } | null>(null)
  const [cobrando, setCobrando] = useState(false)
  const [pago, setPago] = useState<Pago>(pagoInicial)
  const [error, setError] = useState<string | null>(null)

  const totales = lineas.map(totalLinea)
  const faltaPrecio = totales.some((t) => t === null)
  const total = totales.reduce<number>((a, t) => a + (t ?? 0), 0)

  function agregar(p: ProductoMostrador) {
    setError(null)
    setLineas((ls) => {
      const i = ls.findIndex((l) => l.producto.id === p.id)
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, cantidad: l.cantidad + 1 } : l))
      return [...ls, { producto: p, cantidad: 1, precio: p.precio }]
    })
  }

  function cambiar(i: number, cambio: Partial<Linea>) {
    setLineas((ls) => ls.map((l, j) => (j === i ? { ...l, ...cambio } : l)))
  }

  function registrar() {
    setError(null)
    const r = pagosDe(pago, total)
    if ('error' in r) return setError(r.error)
    const efectivo = enEfectivo(pago, total)
    if (pago.recibido !== null && pago.recibido < efectivo) return setError('Lo recibido es menos de lo que se cobra en efectivo')
    vender.mutate(
      {
        cliente_id: cliente?.id ?? null,
        lineas: lineas.map((l) => ({
          producto_id: l.producto.id,
          cantidad: l.cantidad,
          precio: l.precio === l.producto.precio ? null : l.precio,
        })),
        pagos: r.pagos,
        efectivo_recibido: efectivo > 0 ? pago.recibido : null,
      },
      {
        onSuccess: (v) => navigate(`/mostrador/ventas/${v.id}`, { state: { nueva: true } }),
        onError: (e) => setError(e.message),
      },
    )
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_22rem] lg:items-start">
      <div className="flex min-w-0 flex-col gap-4">
        <Buscador onElegir={agregar} />
        <Tarjeta className="overflow-hidden">
          {lineas.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-zinc-600">
              Busca un producto por su nombre o su SKU y presiona Enter para agregarlo.
            </p>
          ) : (
            <ul className="divide-y divide-zinc-100">
              {lineas.map((l, i) => {
                const t = totales[i]
                const sinStock = l.cantidad > l.producto.stock
                return (
                  <li key={l.producto.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                    <div className="min-w-0 flex-1 basis-48">
                      <p className="font-medium">{l.producto.nombre}</p>
                      <p className="text-xs text-zinc-500">
                        {l.producto.sku} · IVA {l.producto.iva_pct} % · Stock {formatoMiles(l.producto.stock)}
                      </p>
                      {sinStock && (
                        <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-amber-800">
                          <TriangleAlert className="size-3.5" aria-hidden="true" /> El sistema dice que no alcanza: se vende y queda el
                          descuadre anotado.
                        </p>
                      )}
                    </div>
                    <label className="flex w-20 flex-col text-xs text-zinc-600">
                      Cantidad
                      <input
                        inputMode="numeric"
                        value={l.cantidad || ''}
                        onChange={(e) => cambiar(i, { cantidad: Math.min(soloPesos(e.target.value) ?? 0, 100000) })}
                        className="rounded-md border border-zinc-300 px-2 py-1.5 text-right text-sm tabular-nums"
                      />
                    </label>
                    <label className="flex w-32 flex-col text-xs text-zinc-600">
                      Precio sin IVA
                      <input
                        inputMode="numeric"
                        value={l.precio === null ? '' : formatoMiles(l.precio)}
                        onChange={(e) => {
                          const v = soloPesos(e.target.value)
                          cambiar(i, { precio: l.producto.precio !== null && v !== null ? Math.min(v, l.producto.precio) : v })
                        }}
                        placeholder={l.producto.precio === null ? 'Precio' : undefined}
                        className="rounded-md border border-zinc-300 px-2 py-1.5 text-right text-sm tabular-nums"
                      />
                    </label>
                    <p className="w-28 text-right font-semibold tabular-nums">{t === null ? 'Falta precio' : formatoCOP(t)}</p>
                    <button
                      onClick={() => setLineas((ls) => ls.filter((_, j) => j !== i))}
                      className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-red-700"
                      aria-label={`Quitar ${l.producto.nombre}`}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </Tarjeta>
        <p className="text-xs text-zinc-500">
          El precio es el de la sucursal; puedes bajarlo si lo negocias, nunca subirlo. Las ventas del mostrador no ganan ni usan
          bonos.
        </p>
      </div>

      <Tarjeta className="flex flex-col gap-4 p-4 lg:sticky lg:top-4">
        {verClientes && <ElegirCliente cliente={cliente} onCambiar={setCliente} />}
        <div className="flex items-baseline justify-between border-t border-zinc-100 pt-3">
          <span className="text-sm text-zinc-600">Total con IVA</span>
          <span className="text-2xl font-semibold tabular-nums">{formatoCOP(total)}</span>
        </div>
        {cobrando ? (
          <>
            <CamposPago total={total} sucursalId={sucursalId} valor={pago} onCambiar={setPago} conVueltas />
            {error && <Alerta tipo="error">{error}</Alerta>}
            <div className="flex gap-2">
              <Boton className="flex-1" onClick={registrar} cargando={vender.isPending}>
                Registrar venta
              </Boton>
              <Boton variante="texto" onClick={() => setCobrando(false)}>
                Volver
              </Boton>
            </div>
          </>
        ) : (
          <>
            {error && <Alerta tipo="error">{error}</Alerta>}
            <Boton
              disabled={lineas.length === 0 || faltaPrecio || lineas.some((l) => l.cantidad <= 0)}
              onClick={() => {
                setError(null)
                setCobrando(true)
              }}
            >
              Cobrar
            </Boton>
            {faltaPrecio && <p className="text-xs text-zinc-600">Ponle precio a los productos que no lo tienen.</p>}
          </>
        )}
      </Tarjeta>
    </div>
  )
}

// Buscador: Enter agrega el primero; las flechas eligen otro.
function Buscador({ onElegir }: { onElegir: (p: ProductoMostrador) => void }) {
  const [q, setQ] = useState('')
  const [activo, setActivo] = useState(0)
  const entrada = useRef<HTMLInputElement>(null)
  const busqueda = useBuscarMostrador(q)
  const items = q.trim() ? (busqueda.data?.items ?? []) : []

  useEffect(() => entrada.current?.focus(), [])

  function elegir(p: ProductoMostrador) {
    onElegir(p)
    setQ('')
    setActivo(0)
    entrada.current?.focus()
  }

  function tecla(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActivo((a) => Math.min(a + 1, items.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActivo((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter' && items[activo] && !busqueda.isPlaceholderData) {
      // Solo con los resultados de lo que está escrito, no los de la búsqueda anterior.
      e.preventDefault()
      elegir(items[activo])
    } else if (e.key === 'Escape') {
      setQ('')
    }
  }

  return (
    <div className="relative">
      <label className="flex items-center gap-2 rounded-xl border border-zinc-300 bg-white px-3 py-2.5 shadow-xs focus-within:border-marca-texto focus-within:ring-2 focus-within:ring-marca/50">
        <Search className="size-5 text-zinc-500" aria-hidden="true" />
        <input
          ref={entrada}
          value={q}
          onChange={(e) => {
            setQ(e.target.value)
            setActivo(0)
          }}
          onKeyDown={tecla}
          placeholder="Buscar por nombre o SKU"
          aria-label="Buscar producto"
          className="w-full bg-transparent text-base outline-none"
        />
      </label>
      {q.trim() && (
        <ul className="absolute inset-x-0 top-full z-10 mt-1 max-h-80 overflow-y-auto rounded-xl border border-zinc-200 bg-white py-1 shadow-lg" role="listbox">
          {items.length === 0 && !busqueda.isFetching && <li className="px-3 py-2 text-sm text-zinc-600">Sin resultados para “{q}”.</li>}
          {items.map((p, i) => (
            <li key={p.id} role="option" aria-selected={i === activo}>
              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => elegir(p)}
                className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm ${i === activo ? 'bg-zinc-100' : 'hover:bg-zinc-50'}`}
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{p.nombre}</span>
                  <span className="text-xs text-zinc-500">
                    {p.sku} · Stock {formatoMiles(p.stock)}
                  </span>
                </span>
                <span className="shrink-0 tabular-nums">{p.precio === null ? 'Sin precio' : formatoCOP(p.precio)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function ElegirCliente({
  cliente,
  onCambiar,
}: {
  cliente: { id: number; nombre: string } | null
  onCambiar: (c: { id: number; nombre: string } | null) => void
}) {
  const [q, setQ] = useState('')
  const clientes = useClientes({ q: q.trim() || undefined })
  const opciones = q.trim() ? (clientes.data?.items ?? []).slice(0, 6) : []

  if (cliente) {
    return (
      <div className="flex items-center justify-between gap-2 text-sm">
        <span>
          Cliente: <strong>{cliente.nombre}</strong>
        </span>
        <button onClick={() => onCambiar(null)} className="text-xs font-medium text-zinc-600 hover:underline">
          Quitar
        </button>
      </div>
    )
  }
  return (
    <div className="relative text-sm">
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Consumidor final (buscar cliente)"
        aria-label="Buscar cliente"
        className="w-full rounded-md border border-zinc-300 px-3 py-2 outline-none focus:border-marca-texto focus:ring-2 focus:ring-marca/50"
      />
      {opciones.length > 0 && (
        <ul className="absolute inset-x-0 top-full z-10 mt-1 rounded-lg border border-zinc-200 bg-white py-1 shadow-lg">
          {opciones.map((c) => (
            <li key={c.id}>
              <button
                onClick={() => {
                  onCambiar({ id: c.id, nombre: c.razon_social })
                  setQ('')
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-zinc-50"
              >
                {c.razon_social}
                {c.nit && <span className="text-xs text-zinc-500"> · {c.nit}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
