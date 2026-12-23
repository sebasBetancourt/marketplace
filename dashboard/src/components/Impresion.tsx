import type { ReactNode } from 'react'
import { Eye, EyeOff, Printer } from 'lucide-react'
import { Boton } from '@/components/ui/Boton'

export type FormatoHoja = 'carta' | 'ticket'

// Vista previa de impresión dentro del panel: el documento se muestra en una
// hoja del tamaño real (carta, o ticket de 80 mm) con los mismos estilos con
// que sale impreso (variante `impresion:` de index.css). Sirve para revisar
// antes de imprimir o de guardar como PDF desde el navegador.
export function BotonesImpresion({ vista, onVista }: { vista: boolean; onVista: (v: boolean) => void }) {
  return (
    <div className="flex gap-2 print:hidden">
      <Boton variante="secundario" onClick={() => onVista(!vista)} aria-pressed={vista}>
        {vista ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
        {vista ? 'Salir de la vista previa' : 'Vista previa'}
      </Boton>
      <Boton variante="secundario" onClick={() => window.print()}>
        <Printer className="size-4" aria-hidden="true" /> Imprimir
      </Boton>
    </div>
  )
}

const hojas: Record<FormatoHoja, string> = {
  // Carta (216 × 279 mm) con márgenes de 12 mm, como la imprime el navegador.
  carta: 'w-[216mm] min-h-[279mm] p-[12mm]',
  ticket: 'w-[80mm] p-[4mm]',
}

export function HojaImpresion({ activa, formato = 'carta', children }: { activa: boolean; formato?: FormatoHoja; children: ReactNode }) {
  if (!activa) return <>{children}</>
  return (
    <div className="mb-3 overflow-x-auto rounded-xl bg-zinc-300/70 p-4 sm:p-8 print:m-0 print:overflow-visible print:bg-transparent print:p-0">
      <p className="mb-3 text-center text-xs text-zinc-600 print:hidden">
        Así saldrá impreso ({formato === 'carta' ? 'hoja carta' : 'ticket de 80 mm'}). Para guardarlo como PDF, usa Imprimir.
      </p>
      <div
        className={`vista-impresion mx-auto bg-white text-zinc-900 shadow-popover print:w-auto print:min-h-0 print:p-0 print:shadow-none ${hojas[formato]}`}
      >
        {children}
      </div>
    </div>
  )
}
