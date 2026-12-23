import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Check, Copy, MapPin, MessageCircle, Phone, Printer, Share2, Truck } from 'lucide-react'
import { Link, useLocation, useParams } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { Logo } from '@/components/Logo'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta, puede } from '@/features/auth/permisos'
import { CobroEntrega } from '@/features/caja/CobroEntrega'
import { generaGuias, useAnularGuia, useCompartirGuia, useGuia, type Guia } from '@/features/despachos/api'
import { useCambiarEstado } from '@/features/pedidos/api'
import { esErrorApi } from '@/lib/api/errores'
import { formatoFechaHora } from '@/lib/fecha'
import { formatoCOP, formatoMiles } from '@/lib/formato'
import { urlTienda } from '@/lib/urls'

const claseEnlace =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-2 py-2 text-sm font-medium text-zinc-800 shadow-xs hover:bg-zinc-50 [&_svg]:shrink-0'

// Guía de despacho (docs/plan-fase4-despacho.md): en pantalla, una copia con los botones
// para entregar; al imprimir, dos copias (original para el cliente y copia para la distribuidora, D10).
export function GuiaPage() {
  const { id } = useParams()
  const consulta = useGuia(Number(id))
  const usuario = useUsuario()
  const location = useLocation()
  const [creada] = useState(() => (location.state as { creada?: boolean } | null)?.creada === true)
  const g = consulta.data

  if (consulta.isError) {
    return esErrorApi(consulta.error, 404) ? (
      <EstadoVacio icono={Truck} titulo="No encontramos esta guía" descripcion="Puede que el enlace esté incompleto o que sea de otra sucursal." />
    ) : (
      <Alerta tipo="error">No pudimos cargar la guía. {consulta.error.message}</Alerta>
    )
  }
  if (!g) return <div className="h-64 animate-pulse rounded-xl bg-white" aria-label="Cargando guía" />

  const vigente = !g.anulada && g.estado_pedido === 'confirmado'
  const gestiona = generaGuias(usuario)
  const telefono = g.datos.cliente.telefono.replace(/\D/g, '')

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 print:hidden">
        {puede(usuario, 'pedidos:ver') ? (
          <Link to={`/pedidos/${g.subpedido_id}`} className="inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
            <ArrowLeft className="size-4" aria-hidden="true" /> Pedido #{g.pedido_id}
          </Link>
        ) : (
          <Link to="/despachos" className="inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
            <ArrowLeft className="size-4" aria-hidden="true" /> Despachos
          </Link>
        )}
        <Boton variante="secundario" onClick={() => window.print()}>
          <Printer className="mr-1.5 size-4" aria-hidden="true" /> Imprimir
        </Boton>
      </div>

      <div className="mx-auto flex max-w-3xl flex-col gap-3 print:hidden">
        {creada && <Alerta tipo="info">Guía generada. Imprímela en dos copias o compártela con quien reparte.</Alerta>}
        {g.anulada && <Alerta tipo="error">Guía anulada: {g.motivo_anulacion}</Alerta>}
        {!g.anulada && g.estado_pedido === 'entregado' && <Alerta tipo="info">Este pedido ya se entregó.</Alerta>}
        {/* Lo de quien reparte, arriba y a mano en el celular. */}
        {vigente && (
          <div className="grid grid-cols-3 gap-2">
            <a href={g.datos.entrega.enlace_maps} target="_blank" rel="noopener noreferrer" className={claseEnlace}>
              <MapPin className="size-4" aria-hidden="true" /> Maps
            </a>
            <a href={`tel:${g.datos.cliente.telefono}`} className={claseEnlace}>
              <Phone className="size-4" aria-hidden="true" /> Llamar
            </a>
            <a
              href={`https://wa.me/${telefono}?text=${encodeURIComponent(
                `Hola, te escribo de ${g.datos.sucursal} por la entrega de tu pedido #${g.pedido_id}.`,
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className={claseEnlace}
            >
              <MessageCircle className="size-4" aria-hidden="true" /> WhatsApp
            </a>
          </div>
        )}
        {vigente && !g.datos.entrega.con_ubicacion && (
          <p className="text-xs text-zinc-500">
            La ferretería no tiene ubicación guardada: Maps busca la dirección y puede llevar a la zona y no a la puerta.
          </p>
        )}
      </div>

      <Copia g={g} etiqueta="Original — cliente" />
      {/* La segunda copia solo sale al imprimir. */}
      <div className="hidden print:block">
        <p className="my-3 border-t border-dashed border-zinc-400 text-center text-[10px] text-zinc-400">Cortar aquí</p>
        <Copia g={g} etiqueta="Copia — distribuidora" />
      </div>

      <div className="mx-auto mt-3 flex max-w-3xl flex-col gap-3 print:hidden">
        {vigente && gestionaEnCuenta(usuario, 'pedidos:gestionar') && <MarcarEntregado g={g} />}
        {vigente && gestiona && <Compartir g={g} />}
        {!g.anulada && gestiona && <Anular id={g.id} />}
      </div>
    </>
  )
}

function Copia({ g, etiqueta }: { g: Guia; etiqueta: string }) {
  const d = g.datos
  return (
    <Tarjeta className="mx-auto max-w-3xl p-4 text-sm sm:p-6 print:max-w-none print:break-inside-avoid print:border-0 print:p-0 print:text-xs">
      <header className="mb-4 flex items-start justify-between gap-4 border-b border-zinc-200 pb-3">
        <div className="flex items-center gap-3">
          <Logo tamano={36} />
          <div>
            <p className="font-semibold">{d.sucursal}</p>
            <p className="text-xs text-zinc-500">Guía de despacho</p>
            {d.sucursal_whatsapp && <p className="text-xs text-zinc-500">{d.sucursal_whatsapp}</p>}
          </div>
        </div>
        <div className="text-right">
          <p className="text-lg font-semibold print:text-base">{g.numero}</p>
          <p className="text-zinc-600">{formatoFechaHora(g.creado_en)}</p>
          <p className="text-zinc-600">Pedido #{d.pedido_id}</p>
          <p className="hidden text-[10px] font-medium tracking-wide text-zinc-500 uppercase print:block">{etiqueta}</p>
        </div>
      </header>
      {g.anulada && <p className="mb-3 font-semibold text-red-700">ANULADA: {g.motivo_anulacion}</p>}

      <dl className="mb-4 grid gap-3 sm:grid-cols-2 print:grid-cols-2">
        <div>
          <dt className="text-xs text-zinc-500">Cliente</dt>
          <dd className="font-medium">{d.cliente.razon_social}</dd>
          {d.cliente.documento && <dd className="text-zinc-600">{d.cliente.documento}</dd>}
          <dd className="text-zinc-600">{d.cliente.telefono}</dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-500">Entregar en</dt>
          <dd>{d.entrega.direccion}</dd>
          {d.entrega.municipio && <dd className="text-zinc-600">{d.entrega.municipio}</dd>}
          {d.forma_pago && (
            <dd className="text-zinc-600">{d.forma_pago === 'contado' ? 'De contado: cobrar al entregar' : 'A crédito'}</dd>
          )}
        </div>
      </dl>

      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="border-b border-zinc-200 text-xs text-zinc-600">
            <tr>
              <th className="py-1.5 pr-2 font-medium">Producto</th>
              <th className="py-1.5 pr-2 text-right font-medium">Cant.</th>
              <th className="py-1.5 pr-2 text-right font-medium">Precio</th>
              <th className="py-1.5 pr-2 text-right font-medium">Desc.</th>
              <th className="py-1.5 pr-2 text-right font-medium">IVA</th>
              <th className="py-1.5 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {d.lineas.map((l, i) => (
              <tr key={i}>
                <td className="py-1.5 pr-2">
                  {l.nombre}
                  <span className="block text-xs text-zinc-500">{l.sku}</span>
                </td>
                <td className="py-1.5 pr-2 text-right whitespace-nowrap tabular-nums">
                  {formatoMiles(l.cantidad)} <span className="text-xs text-zinc-500">{l.unidad}</span>
                </td>
                <td className="py-1.5 pr-2 text-right whitespace-nowrap tabular-nums">{formatoCOP(l.precio)}</td>
                <td className="py-1.5 pr-2 text-right whitespace-nowrap tabular-nums">{l.descuento > 0 ? `−${formatoCOP(l.descuento)}` : '—'}</td>
                <td className="py-1.5 pr-2 text-right whitespace-nowrap tabular-nums">
                  {formatoCOP(l.iva)} <span className="text-xs text-zinc-500">{l.iva_pct} %</span>
                </td>
                <td className="py-1.5 text-right whitespace-nowrap tabular-nums">{formatoCOP(l.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="mt-2 flex flex-col items-end gap-0.5 border-t border-zinc-200 pt-2">
        <Fila texto="Subtotal" valor={d.totales.subtotal} />
        {d.totales.descuento > 0 && <Fila texto="Descuento (bono)" valor={-d.totales.descuento} />}
        <Fila texto="IVA" valor={d.totales.iva} />
        <Fila texto="Total" valor={d.totales.total} fuerte />
      </dl>
      {g.notas && <p className="mt-3 text-zinc-700">Notas: {g.notas}</p>}

      <footer className="mt-10 grid grid-cols-2 gap-8 text-xs text-zinc-600 print:mt-8">
        <div>
          <p className="border-t border-zinc-400 pt-1">Despacha: {g.despachador_nombre}</p>
          <p>C.C. {g.despachador_cedula ?? '________________'}</p>
        </div>
        <div>
          <p className="border-t border-zinc-400 pt-1">Recibe (nombre):</p>
          <p>C.C. ________________ Fecha: ________</p>
        </div>
      </footer>
    </Tarjeta>
  )
}

function Fila({ texto, valor, fuerte }: { texto: string; valor: number; fuerte?: boolean }) {
  return (
    <div className={`flex gap-6 ${fuerte ? 'font-semibold' : ''}`}>
      <dt className={fuerte ? '' : 'text-zinc-600'}>{texto}</dt>
      <dd className="w-28 text-right tabular-nums">{valor < 0 ? `−${formatoCOP(-valor)}` : formatoCOP(valor)}</dd>
    </div>
  )
}

function MarcarEntregado({ g }: { g: Guia }) {
  const cambiar = useCambiarEstado(g.subpedido_id)
  const queryClient = useQueryClient()
  // De contado: entregar registra el cobro en la caja.
  const [cobrando, setCobrando] = useState(false)
  const conCobro = g.datos.forma_pago === 'contado' && g.datos.totales.total > 0
  const alEntregar = () => {
    for (const k of ['guia', 'despachos', 'cartera']) void queryClient.invalidateQueries({ queryKey: [k] })
  }
  if (cobrando) {
    return (
      <Tarjeta className="p-4 text-sm">
        <CobroEntrega
          subpedidoId={g.subpedido_id}
          sucursalId={g.sucursal_id}
          total={g.datos.totales.total}
          onListo={alEntregar}
          onCancelar={() => setCobrando(false)}
        />
      </Tarjeta>
    )
  }
  return (
    <Tarjeta className="flex flex-col gap-2 p-4 text-sm">
      <p className="text-zinc-700">¿Ya la recibieron? Al marcarlo, la cuenta por cobrar empieza a vencer y el enlace externo deja de servir.</p>
      {cambiar.isError && <Alerta tipo="error">{cambiar.error.message}</Alerta>}
      <Boton
        className="w-full sm:w-fit"
        cargando={cambiar.isPending}
        onClick={() => {
          if (conCobro) return setCobrando(true)
          if (confirm(`¿Marcar el pedido #${g.pedido_id} como entregado?`)) cambiar.mutate({ estado: 'entregado' }, { onSuccess: alEntregar })
        }}
      >
        Marcar como entregado
      </Boton>
    </Tarjeta>
  )
}

// Enlace externo para quien reparte sin cuenta (D5): sin documento ni precios por línea.
function Compartir({ g }: { g: Guia }) {
  const compartir = useCompartirGuia(g.id)
  const [copiado, setCopiado] = useState(false)
  const r = compartir.data
  const enlace = r ? `${urlTienda}/guia/${encodeURIComponent(r.token)}` : null

  async function copiar() {
    if (!enlace) return
    try {
      await navigator.clipboard.writeText(enlace)
      setCopiado(true)
    } catch {
      setCopiado(false)
    }
  }

  return (
    <Tarjeta className="flex flex-col gap-2 p-4 text-sm">
      <h2 className="font-semibold">Enlace para quien reparte</h2>
      {enlace && r ? (
        <>
          <p className="text-xs text-zinc-600">
            Sirve hasta el {formatoFechaHora(r.vence_en)}, o hasta que el pedido se entregue o anules la guía. No muestra el
            documento del cliente ni los precios. Si generas otro, este deja de servir.
          </p>
          <input
            readOnly
            value={enlace}
            aria-label="Enlace de la guía"
            onFocus={(e) => e.target.select()}
            className="w-full rounded-md border border-zinc-300 bg-zinc-50 px-2 py-1.5 font-mono text-xs"
          />
          <div className="flex flex-wrap gap-2">
            <a
              href={`https://wa.me/?text=${encodeURIComponent(
                `Guía ${g.numero} para entregar a ${g.datos.cliente.razon_social} (${g.datos.entrega.municipio ?? g.datos.entrega.direccion}): ${enlace}`,
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-tinta px-3 py-1.5 font-semibold text-white shadow-sm hover:bg-tinta-hover"
            >
              <MessageCircle className="size-4" aria-hidden="true" /> Enviar por WhatsApp
            </a>
            <Boton variante="secundario" onClick={copiar}>
              {copiado ? <Check className="mr-1 size-4" aria-hidden="true" /> : <Copy className="mr-1 size-4" aria-hidden="true" />}
              {copiado ? 'Copiado' : 'Copiar'}
            </Boton>
          </div>
        </>
      ) : (
        <>
          <p className="text-zinc-600">Para un transportista sin cuenta: abre la guía en el celular, con Maps y el teléfono del cliente.</p>
          <Boton
            variante="secundario"
            className="w-fit"
            cargando={compartir.isPending}
            onClick={() => {
              setCopiado(false)
              compartir.mutate()
            }}
          >
            <Share2 className="mr-1.5 size-4" aria-hidden="true" /> Compartir enlace
          </Boton>
        </>
      )}
      {compartir.isError && <Alerta tipo="error">{compartir.error.message}</Alerta>}
    </Tarjeta>
  )
}

function Anular({ id }: { id: number }) {
  const anular = useAnularGuia(id)
  const [abierto, setAbierto] = useState(false)
  const [motivo, setMotivo] = useState('')
  if (!abierto) {
    return (
      <div>
        <Boton variante="texto" className="!text-red-700" onClick={() => setAbierto(true)}>
          Anular guía
        </Boton>
      </div>
    )
  }
  return (
    <Tarjeta className="flex flex-col gap-3 p-4 text-sm">
      <p className="text-zinc-700">
        Al anularla, su enlace deja de servir y puedes generar otra (con número nuevo). Este número no se reutiliza.
      </p>
      <Campo etiqueta="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} />
      {anular.isError && <Alerta tipo="error">{anular.error.message}</Alerta>}
      <div className="flex gap-2">
        <Boton className="!bg-red-700 hover:!bg-red-800" cargando={anular.isPending} onClick={() => anular.mutate(motivo, { onSuccess: () => setAbierto(false) })}>
          Anular guía
        </Boton>
        <Boton variante="secundario" onClick={() => setAbierto(false)}>
          Cancelar
        </Boton>
      </div>
    </Tarjeta>
  )
}
