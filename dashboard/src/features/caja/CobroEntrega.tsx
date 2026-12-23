import { useState } from 'react'
import { Camera } from 'lucide-react'
import { Alerta } from '@/components/ui/Alerta'
import { AreaTexto } from '@/components/ui/AreaTexto'
import { Boton } from '@/components/ui/Boton'
import { CamposPago } from '@/features/caja/CamposPago'
import { pagoInicial, pagosDe, type Pago } from '@/features/caja/pago'
import { useEntregar } from '@/features/pedidos/api'
import { esErrorApi } from '@/lib/api/errores'
import { formatoCOP } from '@/lib/formato'

// Marcar entregado: la prueba de entrega (foto y nota; la sucursal decide si la
// foto es obligatoria, fase 10) y, si es de contado, el cobro, que entra a la
// caja de la sucursal (docs/plan-fase5-mostrador-caja.md, D12b). total = 0: sin cobro.
export function CobroEntrega({
  subpedidoId,
  sucursalId,
  total,
  hayReportada = false,
  onListo,
  onCancelar,
}: {
  subpedidoId: number
  sucursalId: number
  total: number
  // El transportista ya reportó la entrega con su foto: sin otra, se confirma esa.
  hayReportada?: boolean
  onListo?: () => void
  onCancelar: () => void
}) {
  const entregar = useEntregar(subpedidoId)
  const [pago, setPago] = useState<Pago>(pagoInicial)
  const [foto, setFoto] = useState<File | null>(null)
  const [nota, setNota] = useState('')
  const [error, setError] = useState<{ mensaje: string; campo?: string } | null>(null)
  const conCobro = total > 0

  function enviar() {
    setError(null)
    let pagos
    if (conCobro) {
      const r = pagosDe(pago, total)
      if ('error' in r) return setError({ mensaje: r.error })
      pagos = r.pagos
    }
    entregar.mutate(
      { foto, nota: nota.trim() || undefined, pagos },
      {
        onSuccess: () => onListo?.(),
        onError: (e) =>
          setError({
            campo: esErrorApi(e) ? e.campo : undefined,
            mensaje:
              esErrorApi(e) && e.campo === 'caja'
                ? 'La caja de la sucursal está cerrada: ábrela en Caja para recibir el efectivo, o registra el pago por transferencia.'
                : e.message,
          }),
      },
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium text-zinc-800">Foto de la entrega</span>
        <label className="flex cursor-pointer items-center gap-2 rounded-md border border-dashed border-zinc-300 px-3 py-2.5 text-sm text-zinc-700 hover:bg-zinc-50">
          <Camera className="size-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{foto ? foto.name : hayReportada ? 'Otra foto (opcional)' : 'Tomar o subir foto'}</span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            className="sr-only"
            onChange={(e) => setFoto(e.target.files?.[0] ?? null)}
          />
        </label>
        <p className={`text-xs ${error?.campo === 'foto' ? 'text-red-600' : 'text-zinc-500'}`}>
          {error?.campo === 'foto' ? error.mensaje : 'De la mercancía en el local o de la guía firmada. Solo la ven tu equipo y la ferretería.'}
        </p>
      </div>
      <AreaTexto etiqueta="Nota (opcional)" rows={2} maxLength={500} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Quién recibió, novedades…" />
      {conCobro && (
        <>
          <p className="text-sm text-zinc-700">
            Es de contado: registra cómo lo pagaron. <strong className="tabular-nums">{formatoCOP(total)}</strong> entran a la caja.
          </p>
          <CamposPago total={total} sucursalId={sucursalId} valor={pago} onCambiar={setPago} />
        </>
      )}
      {error && error.campo !== 'foto' && <Alerta tipo="error">{error.mensaje}</Alerta>}
      <div className="flex gap-2">
        <Boton onClick={enviar} cargando={entregar.isPending}>
          {conCobro ? 'Entregar y registrar el cobro' : 'Marcar como entregado'}
        </Boton>
        <Boton variante="texto" onClick={onCancelar}>
          Cancelar
        </Boton>
      </div>
    </div>
  )
}
