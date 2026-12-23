import { useEffect, useState } from 'react'
import { ExternalLink, Eye, EyeOff, LoaderCircle } from 'lucide-react'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'

// Vista previa del PDF dentro del panel, sin descargarlo. La API no deja que
// sus respuestas se metan en un iframe (X-Frame-Options), así que se pide con
// la sesión y se muestra desde la memoria del navegador (blob:), que la CSP
// del panel permite en frame-src. Ocupa toda la fila de botones.
export function VistaPdf({ url, titulo }: { url: string; titulo: string }) {
  const [abierta, setAbierta] = useState(false)
  const [blob, setBlob] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Se libera la memoria al salir de la página.
  useEffect(
    () => () => {
      if (blob) URL.revokeObjectURL(blob)
    },
    [blob],
  )

  async function alternar() {
    if (abierta) return setAbierta(false)
    setAbierta(true)
    if (blob || cargando) return
    setError(null)
    setCargando(true)
    try {
      const r = await fetch(url, { credentials: 'include' })
      if (!r.ok) throw new Error(r.status === 404 ? 'Factus todavía no entregó el PDF de este documento.' : 'No pudimos cargar el PDF. Intenta de nuevo.')
      const b = await r.blob()
      setBlob(URL.createObjectURL(new Blob([b], { type: 'application/pdf' })))
    } catch (e) {
      setError(e instanceof TypeError ? 'No hay conexión con el servidor. Revisa tu internet.' : e instanceof Error ? e.message : 'No pudimos cargar el PDF.')
    } finally {
      setCargando(false)
    }
  }

  return (
    <>
      <Boton variante="secundario" onClick={alternar} aria-expanded={abierta} aria-controls="vista-pdf">
        {abierta ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
        {abierta ? 'Ocultar' : 'Ver aquí'}
      </Boton>
      {abierta && (
        <div id="vista-pdf" className="order-last basis-full overflow-hidden rounded-lg ring-1 ring-zinc-200">
          <div className="flex items-center justify-between gap-2 border-b border-zinc-100 bg-zinc-50 px-3 py-2 text-xs">
            <span className="font-medium text-zinc-700">{titulo}</span>
            {blob && (
              <a href={blob} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-zinc-600 hover:text-zinc-900 hover:underline">
                <ExternalLink className="size-3.5" aria-hidden="true" /> Abrir en otra pestaña
              </a>
            )}
          </div>
          {error ? (
            <div className="p-4">
              <Alerta tipo="error">{error}</Alerta>
            </div>
          ) : blob ? (
            <iframe src={`${blob}#navpanes=0&view=FitH`} title={titulo} className="h-[75vh] min-h-[480px] w-full bg-zinc-100" />
          ) : (
            <div className="flex h-[50vh] items-center justify-center gap-2 text-sm text-zinc-500" role="status">
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Cargando la factura…
            </div>
          )}
        </div>
      )}
    </>
  )
}
