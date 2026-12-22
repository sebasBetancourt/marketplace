import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { CamposPago } from '@/features/caja/CamposPago'
import { pagoInicial, pagosDe, type Pago } from '@/features/caja/pago'
import { useCambiarEstado } from '@/features/pedidos/api'
import { esErrorApi } from '@/lib/api/errores'
import { formatoCOP } from '@/lib/formato'

// Entregar un pedido de contado registra su cobro: el dinero entra a la caja de
// la sucursal (docs/plan-fase5-mostrador-caja.md, D12b). El efectivo exige la caja abierta.
export function CobroEntrega({
  subpedidoId,
  sucursalId,
  total,
  onListo,
  onCancelar,
}: {
  subpedidoId: number
  sucursalId: number
  total: number
  onListo?: () => void
  onCancelar: () => void
}) {
  const cambiar = useCambiarEstado(subpedidoId)
  const queryClient = useQueryClient()
  const [pago, setPago] = useState<Pago>(pagoInicial)
  const [error, setError] = useState<string | null>(null)

  function entregar() {
    setError(null)
    const r = pagosDe(pago, total)
    if ('error' in r) return setError(r.error)
    cambiar.mutate(
      { estado: 'entregado', pagos: r.pagos },
      {
        onSuccess: () => {
          for (const k of ['caja', 'caja-movimientos', 'guia', 'despachos', 'cartera']) void queryClient.invalidateQueries({ queryKey: [k] })
          onListo?.()
        },
        onError: (e) =>
          setError(
            esErrorApi(e) && e.campo === 'caja'
              ? 'La caja de la sucursal está cerrada: ábrela en Caja para recibir el efectivo, o registra el pago por transferencia.'
              : e.message,
          ),
      },
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-zinc-700">
        Es de contado: registra cómo lo pagaron. <strong className="tabular-nums">{formatoCOP(total)}</strong> entran a la caja.
      </p>
      <CamposPago total={total} sucursalId={sucursalId} valor={pago} onCambiar={setPago} />
      {error && <Alerta tipo="error">{error}</Alerta>}
      <div className="flex gap-2">
        <Boton onClick={entregar} cargando={cambiar.isPending}>
          Entregar y registrar el cobro
        </Boton>
        <Boton variante="texto" onClick={onCancelar}>
          Cancelar
        </Boton>
      </div>
    </div>
  )
}
