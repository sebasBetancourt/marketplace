import { useState } from 'react'
import { Camera } from 'lucide-react'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { Insignia } from '@/components/ui/Insignia'
import { useUsuario } from '@/features/auth/contexto'
import { puede } from '@/features/auth/permisos'
import { urlFotoEntrega, useRechazarEntrega, type SubpedidoPanel } from '@/features/pedidos/api'
import { formatoFechaHora } from '@/lib/fecha'

// Prueba de entrega (fase 10): la confirmada, o la que reportó el transportista
// desde el enlace de la guía y falta confirmar (al marcar entregado) o rechazar.
export function EntregaDelPedido({ sub }: { sub: SubpedidoPanel }) {
  const usuario = useUsuario()
  const rechazar = useRechazarEntrega(sub.id)
  const [rechazando, setRechazando] = useState(false)
  const [motivo, setMotivo] = useState('')
  const e = sub.entrega
  if (!e) return null
  const reportada = e.estado === 'reportada'

  return (
    <Tarjeta className="p-4 text-sm">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 font-semibold">
          <Camera className="size-4" aria-hidden="true" /> Prueba de entrega
        </h2>
        {reportada ? <Insignia tono="amarillo">Por confirmar</Insignia> : <Insignia tono="verde">Confirmada</Insignia>}
      </div>
      <p className="text-zinc-600">
        {e.origen === 'enlace' ? 'La reportó el transportista' : `La registró ${e.creado_por ?? 'tu equipo'}`} el {formatoFechaHora(e.creado_en)}
        {!reportada && e.origen === 'enlace' && e.resuelto_por && `; la confirmó ${e.resuelto_por}`}.
      </p>
      {e.nota && <p className="mt-1 text-zinc-800">“{e.nota}”</p>}
      {e.tiene_foto && (
        <a href={urlFotoEntrega(sub.id)} target="_blank" rel="noreferrer" className="mt-3 block">
          <img
            src={urlFotoEntrega(sub.id)}
            alt="Foto de la entrega"
            className="max-h-64 w-full rounded-lg border border-zinc-200 object-contain"
          />
        </a>
      )}
      {reportada && sub.transiciones.includes('entregado') && (
        <p className="mt-3 text-xs text-zinc-600">Si está bien, marca el pedido como entregado: se confirma con esta foto.</p>
      )}
      {reportada && puede(usuario, 'pedidos:gestionar') && (
        <div className="mt-2">
          {rechazar.isError && (
            <div className="mb-2">
              <Alerta tipo="error">{rechazar.error.message}</Alerta>
            </div>
          )}
          {rechazando ? (
            <div className="flex flex-col gap-2">
              <Campo etiqueta="¿Por qué no la aceptas?" value={motivo} maxLength={500} onChange={(ev) => setMotivo(ev.target.value)} />
              <div className="flex gap-2">
                <Boton
                  cargando={rechazar.isPending}
                  className="!bg-red-700 hover:!bg-red-800"
                  onClick={() => rechazar.mutate(motivo, { onSuccess: () => setRechazando(false) })}
                >
                  Rechazar entrega
                </Boton>
                <Boton variante="texto" onClick={() => setRechazando(false)}>
                  Cancelar
                </Boton>
              </div>
            </div>
          ) : (
            <button onClick={() => setRechazando(true)} className="text-sm font-medium text-red-700 hover:underline">
              No reconozco esta entrega
            </button>
          )}
        </div>
      )}
    </Tarjeta>
  )
}
