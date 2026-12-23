import { CamposVenta } from '@/features/cartera/CamposVenta'
import { CuentaDelPedido } from '@/features/cartera/CuentaDelPedido'
import { CobroEntrega } from '@/features/caja/CobroEntrega'
import { GuiaDelPedido } from '@/features/despachos/GuiaDelPedido'
import { EntregaDelPedido } from '@/features/pedidos/EntregaDelPedido'
import { FacturasDelPedido } from '@/features/facturacion/FacturasDelPedido'
import { ventaInicial, type Venta } from '@/features/cartera/textos'
import { useState } from 'react'
import { ArrowLeft, Gift, Inbox, MessageCircle, Phone, TriangleAlert } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { AreaTexto } from '@/components/ui/AreaTexto'
import { Boton } from '@/components/ui/Boton'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import { useSucursalActual } from '@/features/sucursales/contexto'
import { porcentaje } from '@/features/bonos/textos'
import {
  useCambiarEstado,
  useEditarPrecios,
  useSubpedido,
  type EstadoPedido,
  type SubpedidoPanel,
} from '@/features/pedidos/api'
import { usePropuestaSalida, useRegistrarLote } from '@/features/stock/api'
import { EstadoPedidoInsignia } from '@/features/pedidos/EstadoPedidoInsignia'
import { estados } from '@/features/pedidos/estados'
import { esErrorApi } from '@/lib/api/errores'
import { formatoFechaHora } from '@/lib/fecha'
import { VendedorDelPedido } from '@/features/vendedores/Vendedor'
import { formatoCOP, formatoMiles } from '@/lib/formato'

export function SubpedidoPage() {
  const { id } = useParams()
  const numero = Number(id)
  const consulta = useSubpedido(numero)
  // Vive aquí y no en Detalle: Detalle se vuelve a montar cada vez que el pedido cambia.
  const [aviso, setAviso] = useState<string | null>(null)

  if (consulta.isError) {
    return (
      <>
        <Volver />
        {esErrorApi(consulta.error, 404) ? (
          <EstadoVacio
            icono={Inbox}
            titulo="No encontramos este pedido"
            descripcion="Puede que el enlace esté incompleto o que el pedido sea de otra distribuidora."
          />
        ) : (
          <Alerta tipo="error">No pudimos cargar el pedido. {consulta.error.message}</Alerta>
        )}
      </>
    )
  }
  if (!consulta.data) {
    return (
      <>
        <Volver />
        <div className="h-64 animate-pulse rounded-xl bg-white" aria-label="Cargando pedido" />
      </>
    )
  }
  // key: al cambiar el pedido (estado o precios) el formulario arranca de los datos nuevos.
  return (
    <Detalle
      key={`${consulta.data.id}-${consulta.data.actualizado_en}`}
      sub={consulta.data}
      aviso={aviso}
      setAviso={setAviso}
    />
  )
}

function Volver() {
  return (
    <Link to="/pedidos" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
      <ArrowLeft className="size-4" aria-hidden="true" /> Pedidos
    </Link>
  )
}

// Precio que vale para el total: el acordado si existe; si no, el estándar.
function vigente(acordado: string, estandar: number | null) {
  return acordado !== '' ? Number(acordado) : estandar
}

function Detalle({
  sub,
  aviso,
  setAviso,
}: {
  sub: SubpedidoPanel
  aviso: string | null
  setAviso: (a: string | null) => void
}) {
  const usuario = useUsuario()
  const { sucursales } = useSucursalActual()
  const editarPrecios = useEditarPrecios(sub.id)
  // Precios acordados como texto (solo dígitos) mientras se editan.
  const inicial = Object.fromEntries(sub.items.map((i) => [i.id, i.precio_acordado?.toString() ?? '']))
  const [precios, setPrecios] = useState<Record<number, string>>(inicial)
  const [errorPrecios, setErrorPrecios] = useState<string | null>(null)

  const cambiados = sub.items.filter((i) => precios[i.id] !== inicial[i.id])
  // Subtotal en vivo mientras se editan los precios; el IVA y el total los
  // calcula la API (la misma regla que la cartera) con los precios guardados.
  let subtotalEnEdicion = 0
  let sinPrecio = 0
  for (const it of sub.items) {
    const p = vigente(precios[it.id], it.precio_estandar)
    if (p === null) {
      sinPrecio++
      continue
    }
    subtotalEnEdicion += p * it.cantidad
  }
  const editando = cambiados.length > 0
  const { subtotal, descuento, iva, total } = sub.totales
  const stockBajo = sub.items.filter((i) => i.stock_insuficiente).length

  function guardarPrecios() {
    setErrorPrecios(null)
    editarPrecios.mutate(
      cambiados.map((i) => ({ detalle_id: i.id, precio_acordado: precios[i.id] === '' ? null : Number(precios[i.id]) })),
      {
        onSuccess: () => setAviso('Precios guardados. La ferretería ya los ve.'),
        onError: (e) => setErrorPrecios(e.message),
      },
    )
  }

  return (
    <>
      <Volver />
      <PageHeader
        titulo={`Pedido #${sub.pedido_id} · ${sub.cliente.razon_social}`}
        icono={Inbox}
        acciones={<EstadoPedidoInsignia estado={sub.estado} />}
      />

      <div className="mb-4 flex flex-col gap-2 empty:hidden">
        {aviso && cambiados.length === 0 && <Alerta tipo="info">{aviso}</Alerta>}
        {stockBajo > 0 && sub.precios_editables && (
          <Alerta tipo="aviso">
            {stockBajo === 1 ? 'Un producto pide' : `${stockBajo} productos piden`} más unidades de las que tienes en stock.
            Puedes confirmar igual; revisa si alcanzas a despachar.
          </Alerta>
        )}
        {sub.motivo_estado && (sub.estado === 'rechazado' || sub.estado === 'cancelado') && (
          <Alerta tipo="info">
            {sub.estado === 'cancelado' ? 'La ferretería lo canceló' : 'Lo rechazaste'}: {sub.motivo_estado}
          </Alerta>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_20rem] lg:items-start">
        {/* min-w-0: sin esto, la tabla ancha estira la columna en celular. */}
        <div className="flex min-w-0 flex-col gap-4">
          <Tarjeta className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
              <h2 className="text-sm font-semibold">Productos</h2>
              {sub.precios_editables && (
                <Boton onClick={guardarPrecios} cargando={editarPrecios.isPending} disabled={cambiados.length === 0}>
                  Guardar precios
                </Boton>
              )}
            </div>
            {errorPrecios && (
              <div className="px-4 pt-3">
                <Alerta tipo="error">{errorPrecios}</Alerta>
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-zinc-50 text-xs text-zinc-600">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-medium">Producto</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">Cantidad</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">Precio estándar</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">Precio acordado</th>
                    <th scope="col" className="px-4 py-2.5 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {sub.items.map((it) => {
                    const p = vigente(precios[it.id], it.precio_estandar)
                    return (
                      <tr key={it.id}>
                        <td className="px-4 py-3">
                          <Link to={`/productos/${it.producto_id}`} className="font-medium text-zinc-900 hover:underline">
                            {it.nombre}
                          </Link>
                          <p className="text-xs text-zinc-500">
                            {it.sku} · IVA {it.iva_pct} %
                          </p>
                          {it.bono_bp !== null && (
                            <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-marca px-2 py-0.5 text-xs font-semibold text-marca-contraste">
                              <Gift className="size-3" aria-hidden="true" /> Bono {porcentaje(it.bono_bp)}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">
                          {formatoMiles(it.cantidad)} <span className="text-xs text-zinc-500">{it.unidad_venta}</span>
                          {it.stock_insuficiente && (
                            <span className="mt-0.5 flex items-center justify-end gap-1 text-xs font-medium text-red-700">
                              <TriangleAlert className="size-3.5" aria-hidden="true" /> Stock: {formatoMiles(it.stock)}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums text-zinc-600">
                          {it.precio_estandar === null ? 'Se negocia' : formatoCOP(it.precio_estandar)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {sub.precios_editables ? (
                            <label className="ml-auto flex w-32 items-center rounded-md border border-zinc-300 bg-white px-2 focus-within:border-marca-texto focus-within:ring-2 focus-within:ring-marca/50">
                              <span className="text-zinc-500">$</span>
                              <input
                                inputMode="numeric"
                                value={precios[it.id] === '' ? '' : formatoMiles(Number(precios[it.id]))}
                                onChange={(e) => {
                                  setAviso(null)
                                  setPrecios({ ...precios, [it.id]: e.target.value.replace(/\D/g, '').slice(0, 10) })
                                }}
                                placeholder={it.precio_estandar === null ? 'Precio' : formatoMiles(it.precio_estandar)}
                                aria-label={`Precio acordado de ${it.nombre}, sin IVA`}
                                className="w-full bg-transparent py-1.5 pl-1 text-right tabular-nums outline-none"
                              />
                            </label>
                          ) : (
                            <span className="tabular-nums">
                              {it.precio_acordado === null ? '—' : formatoCOP(it.precio_acordado)}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums font-medium">
                          {p === null ? <span className="font-normal text-zinc-500">Sin precio</span> : formatoCOP(p * it.cantidad)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <dl className="flex flex-col items-end gap-1 border-t border-zinc-200 px-4 py-3 text-sm">
              <div className="flex gap-6">
                <dt className="text-zinc-600">Subtotal</dt>
                <dd className="w-28 text-right tabular-nums">{formatoCOP(editando ? subtotalEnEdicion : subtotal)}</dd>
              </div>
              {editando ? (
                <p className="text-xs text-zinc-500">El bono, el IVA y el total se calculan al guardar los precios.</p>
              ) : (
                <>
                  {descuento > 0 && (
                    <div className="flex gap-6">
                      <dt className="text-zinc-600">
                        {sub.bono.aplicado === null ? 'Bono reservado (se aplica al confirmar)' : 'Bono de la ferretería'}
                      </dt>
                      <dd className="w-28 text-right tabular-nums">−{formatoCOP(descuento)}</dd>
                    </div>
                  )}
                  <div className="flex gap-6">
                    <dt className="text-zinc-600">IVA</dt>
                    <dd className="w-28 text-right tabular-nums">{formatoCOP(iva)}</dd>
                  </div>
                  <div className="flex gap-6 font-semibold">
                    <dt>Total</dt>
                    <dd className="w-28 text-right tabular-nums">{formatoCOP(total)}</dd>
                  </div>
                </>
              )}
              {sinPrecio > 0 && (
                <p className="text-xs text-zinc-500">
                  {sinPrecio === 1 ? '1 producto sin precio' : `${sinPrecio} productos sin precio`}: ponle el precio acordado
                  para poder confirmar.
                </p>
              )}
              {sub.precios_editables && (
                <p className="text-xs text-zinc-500">
                  Los precios son sin IVA. Si dejas el acordado vacío, al confirmar queda el precio estándar.
                </p>
              )}
            </dl>
          </Tarjeta>

          <Tarjeta className="p-4">
            <h2 className="mb-3 text-sm font-semibold">Historial</h2>
            <ol className="flex flex-col gap-3 border-l-2 border-zinc-200 pl-4 text-sm">
              {sub.eventos.map((e, i) => (
                <li key={i}>
                  <p>
                    <span className="font-medium">{estados[e.estado_nuevo].texto}</span>
                    {e.usuario && <span className="text-zinc-600"> · {e.usuario}</span>}
                  </p>
                  <p className="text-xs text-zinc-500">{formatoFechaHora(e.creado_en)}</p>
                  {e.nota && <p className="mt-0.5 text-zinc-700">{e.nota}</p>}
                </li>
              ))}
            </ol>
          </Tarjeta>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Acciones sub={sub} preciosSinGuardar={cambiados.length > 0} setAviso={setAviso} />
          <EntregaDelPedido sub={sub} />
          <GuiaDelPedido sub={sub} />
          <FacturasDelPedido sub={sub} />
          <CuentaDelPedido sub={sub} />
          <BonoSubpedido sub={sub} precios={precios} />
          {(sub.estado === 'confirmado' || sub.estado === 'entregado') && gestionaEnCuenta(usuario, 'stock:ajustar') && (
            <SalidaInventario subId={sub.id} />
          )}
          <Tarjeta className="p-4 text-sm">
            <h2 className="mb-2 font-semibold">Ferretería</h2>
            <p className="font-medium">{sub.cliente.razon_social}</p>
            {sub.cliente.nit && <p className="text-zinc-600">NIT {sub.cliente.nit}</p>}
            <p className="text-zinc-600">{sub.cliente.ciudad}</p>
            {sub.cliente.email && <p className="truncate text-zinc-600">{sub.cliente.email}</p>}
            {/* Sin el módulo Clientes la API no manda el contacto (Ley 1581). */}
            {sub.cliente.telefono && (
              <div className="mt-3 flex flex-wrap gap-2">
                <a
                  href={`https://wa.me/${sub.cliente.telefono.replace(/\D/g, '')}?text=${encodeURIComponent(
                    `Hola, te escribo de ${sub.sucursal.nombre} por tu pedido #${sub.pedido_id} en S.T.A.R.`,
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-1.5 font-medium shadow-xs hover:bg-zinc-50"
                >
                  <MessageCircle className="size-4" aria-hidden="true" /> WhatsApp
                </a>
                <a
                  href={`tel:${sub.cliente.telefono}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-1.5 font-medium shadow-xs hover:bg-zinc-50"
                >
                  <Phone className="size-4" aria-hidden="true" /> {sub.cliente.telefono}
                </a>
              </div>
            )}
          </Tarjeta>
          <Tarjeta className="p-4 text-sm">
            <h2 className="mb-2 font-semibold">Entrega</h2>
            <p>{sub.direccion_entrega}</p>
            {sub.notas && <p className="mt-2 whitespace-pre-line text-zinc-700">{sub.notas}</p>}
            <dl className="mt-3 flex flex-col gap-1 border-t border-zinc-100 pt-3 text-xs text-zinc-600">
              <div>Recibido el {formatoFechaHora(sub.creado_en)}</div>
              {sub.operador && <div>Lo gestiona {sub.operador.nombre}</div>}
              {usuario.proveedor_id !== null && <VendedorDelPedido subpedidoId={sub.id} vendedor={sub.vendedor ?? null} />}
              {usuario.proveedor_id === null && <div>Distribuidora: {sub.proveedor.nombre}</div>}
              {sucursales.length > 1 && <div>Sucursal: {sub.sucursal.nombre}</div>}
            </dl>
          </Tarjeta>
        </div>
      </div>
    </>
  )
}

// Bono del subpedido: lo que la ferretería usa de su saldo y lo que gana al
// entregarse. El estimado sigue los precios que se están editando.
function BonoSubpedido({ sub, precios }: { sub: SubpedidoPanel; precios: Record<number, string> }) {
  const { bono } = sub
  if (bono.lineas === 0 && bono.usado === 0 && bono.ganado === null) return null
  let base = 0
  let total = 0
  let faltan = 0
  for (const it of sub.items) {
    const p = vigente(precios[it.id], it.precio_estandar)
    if (p !== null) total += p * it.cantidad
    if (it.bono_bp === null) continue
    if (p === null) faltan++
    else base += Math.floor((p * it.cantidad * it.bono_bp) / 10000)
  }
  const usado = bono.aplicado ?? bono.usado
  const estimado = total > 0 ? Math.floor((base * Math.max(total - Math.min(usado, total), 0)) / total) : 0
  const cerrado = sub.estado === 'cancelado' || sub.estado === 'rechazado'
  return (
    <Tarjeta className="p-4 text-sm">
      <h2 className="mb-2 flex items-center gap-1.5 font-semibold">
        <Gift className="size-4" aria-hidden="true" /> Bono
      </h2>
      <dl className="flex flex-col gap-1.5">
        {bono.usado > 0 && (
          <div className="flex justify-between gap-3">
            <dt className="text-zinc-600">
              {bono.aplicado !== null ? 'Saldo aplicado' : cerrado ? 'Saldo devuelto' : 'Saldo reservado'}
            </dt>
            <dd className="tabular-nums">{formatoCOP(bono.aplicado ?? bono.usado)}</dd>
          </div>
        )}
        {bono.ganado !== null ? (
          <div className="flex justify-between gap-3 font-semibold">
            <dt>Ganó al entregar</dt>
            <dd className="tabular-nums">{formatoCOP(bono.ganado)}</dd>
          </div>
        ) : (
          !cerrado &&
          bono.lineas > 0 && (
            <div className="flex justify-between gap-3 font-semibold">
              <dt>Ganará al entregar</dt>
              <dd className="tabular-nums">{faltan > 0 ? 'Falta precio' : formatoCOP(estimado)}</dd>
            </div>
          )
        )}
      </dl>
      {!cerrado && bono.ganado === null && bono.lineas > 0 && (
        <p className="mt-2 text-xs text-zinc-500">
          Sobre el valor sin IVA, menos el saldo usado. Entra a su billetera cuando marques el pedido como entregado.
        </p>
      )}
      <Link to={`/clientes/${sub.cliente.id}`} className="mt-3 inline-block text-sm font-medium text-marca-texto hover:underline">
        Ver su billetera
      </Link>
    </Tarjeta>
  )
}

function SalidaInventario({ subId }: { subId: number }) {
  const propuesta = usePropuestaSalida(subId)
  const lote = useRegistrarLote()
  const [aviso, setAviso] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const datos = propuesta.data

  if (propuesta.isPending || !datos) return null

  if (datos.ya_registrada) {
    return (
      <Tarjeta className="p-4 text-sm">
        <p>
          Salida registrada.{' '}
          <Link to="/stock/movimientos" className="font-medium text-tinta hover:underline">
            Ver en inventario
          </Link>
        </p>
      </Tarjeta>
    )
  }

  return (
    <Tarjeta className="p-4">
      <h2 className="mb-2 text-sm font-semibold">Inventario</h2>
      <p className="mb-3 text-sm text-zinc-600">
        El pedido no descuenta el stock solo. Confirma las cantidades para registrar la salida.
      </p>
      {aviso && (
        <div className="mb-3">
          <Alerta tipo="info">{aviso}</Alerta>
        </div>
      )}
      {error && (
        <div className="mb-3">
          <Alerta tipo="error">{error}</Alerta>
        </div>
      )}
      <ul className="mb-3 text-sm text-zinc-700">
        {datos.items.map((i) => (
          <li key={i.producto_id}>
            {i.nombre}: {i.cantidad} (hay {i.stock})
          </li>
        ))}
      </ul>
      <Boton
        className="w-full"
        cargando={lote.isPending}
        onClick={() => {
          setError(null)
          if (!confirm('¿Registrar la salida de inventario con estas cantidades?')) return
          lote.mutate(
            {
              subpedido_id: subId,
              items: datos.items.map((i) => ({
                producto_id: i.producto_id,
                tipo: 'salida_pedido' as const,
                cantidad: i.cantidad,
                subpedido_id: subId,
              })),
            },
            {
              onSuccess: () => {
                setAviso('Salida registrada.')
                void propuesta.refetch()
              },
              onError: (e) => setError(e.message),
            },
          )
        }}
      >
        Registrar salida de inventario
      </Boton>
    </Tarjeta>
  )
}

function Acciones({
  sub,
  preciosSinGuardar,
  setAviso,
}: {
  sub: SubpedidoPanel
  preciosSinGuardar: boolean
  setAviso: (a: string | null) => void
}) {
  const cambiar = useCambiarEstado(sub.id)
  const [rechazando, setRechazando] = useState(false)
  // Al confirmar se elige contado o crédito (sugerido por la condición del cliente).
  const [confirmando, setConfirmando] = useState(false)
  // Entregar pide la prueba de entrega y, si es de contado, el cobro (entra a la caja).
  const [cobrando, setCobrando] = useState(false)
  const conCobro = sub.forma_pago === 'contado' && sub.totales.total > 0
  const [venta, setVenta] = useState<Venta>(() => ventaInicial(sub))
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState<{ mensaje: string; campo?: string } | null>(null)

  if (sub.transiciones.length === 0) return null

  function ir(estado: EstadoPedido, conMotivo?: string) {
    setError(null)
    setAviso(null)
    const conVenta =
      estado === 'confirmado'
        ? { forma_pago: venta.forma, plazo_dias: venta.forma === 'credito' ? Number(venta.plazo) || null : null }
        : {}
    cambiar.mutate(
      { estado, motivo: conMotivo, ...conVenta },
      {
        onSuccess: () => {
          setConfirmando(false)
          setAviso(`Pedido ${estados[estado].texto.toLowerCase()}. La ferretería ya ve el cambio.`)
        },
        onError: (e) => setError({ mensaje: e.message, campo: esErrorApi(e) ? e.campo : undefined }),
      },
    )
  }

  const principales = sub.transiciones.filter((t) => t !== 'rechazado')
  const puedeRechazar = sub.transiciones.includes('rechazado')

  return (
    <Tarjeta className="p-4">
      <h2 className="mb-3 text-sm font-semibold">¿Qué sigue?</h2>
      {error && !error.campo && (
        <div className="mb-3">
          <Alerta tipo="error">{error.mensaje}</Alerta>
        </div>
      )}
      {preciosSinGuardar && (
        <p className="mb-3 text-xs text-zinc-600">Guarda los precios antes de cambiar el estado.</p>
      )}
      {cobrando ? (
        <CobroEntrega
          subpedidoId={sub.id}
          sucursalId={sub.sucursal.id}
          total={conCobro ? sub.totales.total : 0}
          hayReportada={sub.entrega?.estado === 'reportada'}
          onListo={() => {
            setCobrando(false)
            setAviso(conCobro ? 'Pedido entregado y cobro registrado en la caja.' : 'Pedido entregado. La ferretería ya ve el cambio.')
          }}
          onCancelar={() => setCobrando(false)}
        />
      ) : confirmando ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-zinc-700">
            Total: <strong className="tabular-nums">{formatoCOP(sub.totales.total)}</strong>
          </p>
          <CamposVenta sub={sub} venta={venta} onCambiar={setVenta} />
          {error?.campo && <Alerta tipo="error">{error.mensaje}</Alerta>}
          <div className="flex gap-2">
            <Boton onClick={() => ir('confirmado')} cargando={cambiar.isPending}>
              Confirmar pedido
            </Boton>
            <Boton variante="texto" onClick={() => setConfirmando(false)}>
              Cancelar
            </Boton>
          </div>
        </div>
      ) : !rechazando ? (
        <div className="flex flex-col gap-2">
          {principales.map((t) => (
            <Boton
              key={t}
              variante={t === 'en_negociacion' ? 'secundario' : 'primario'}
              onClick={() =>
                t === 'confirmado' ? setConfirmando(true) : t === 'entregado' ? setCobrando(true) : ir(t)
              }
              disabled={preciosSinGuardar || cambiar.isPending}
              className="w-full"
            >
              {estados[t].accion}
            </Boton>
          ))}
          {puedeRechazar && (
            <button
              onClick={() => setRechazando(true)}
              className="mt-1 text-sm font-medium text-red-700 hover:underline"
            >
              Rechazar pedido
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <AreaTexto
            etiqueta="¿Por qué lo rechazas?"
            ayuda="La ferretería verá este motivo."
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            maxLength={500}
            rows={3}
            error={error?.campo === 'motivo' ? error.mensaje : undefined}
          />
          <div className="flex gap-2">
            <button
              onClick={() => ir('rechazado', motivo)}
              disabled={cambiar.isPending}
              className="rounded-lg bg-red-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60"
            >
              {cambiar.isPending ? 'Un momento…' : 'Rechazar pedido'}
            </button>
            <Boton variante="texto" onClick={() => setRechazando(false)}>
              Cancelar
            </Boton>
          </div>
        </div>
      )}
    </Tarjeta>
  )
}
