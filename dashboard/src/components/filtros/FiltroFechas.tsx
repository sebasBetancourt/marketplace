import { CalendarDays } from 'lucide-react'
import { Desplegable } from '@/components/filtros/Desplegable'
import { QuitarFiltro } from '@/components/filtros/Opciones'
import { textoRango } from '@/lib/textoRango'

const dia = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function atajos() {
  const hoy = new Date()
  const hace = (n: number) => dia(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - n))
  return [
    { texto: 'Hoy', desde: dia(hoy), hasta: dia(hoy) },
    { texto: 'Últimos 7 días', desde: hace(6), hasta: dia(hoy) },
    { texto: 'Últimos 30 días', desde: hace(29), hasta: dia(hoy) },
    { texto: 'Este mes', desde: dia(new Date(hoy.getFullYear(), hoy.getMonth(), 1)), hasta: dia(hoy) },
  ]
}

// Filtro de fechas: atajos frecuentes y un rango a la medida.
export function FiltroFechas({
  etiqueta = 'Fecha',
  desde,
  hasta,
  onCambiar,
}: {
  etiqueta?: string
  desde: string
  hasta: string
  onCambiar: (desde: string, hasta: string) => void
}) {
  return (
    <Desplegable etiqueta={etiqueta} resumen={textoRango(desde, hasta)} icono={<CalendarDays className="size-4 text-zinc-500" aria-hidden="true" />} ancho="w-72">
      {(cerrar) => (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-1">
            {atajos().map((a) => (
              <button
                key={a.texto}
                type="button"
                onClick={() => {
                  onCambiar(a.desde, a.hasta)
                  cerrar()
                }}
                className={`rounded-lg px-2 py-1.5 text-left text-sm hover:bg-zinc-100 ${desde === a.desde && hasta === a.hasta ? 'bg-zinc-100 font-semibold' : ''}`}
              >
                {a.texto}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 border-t border-zinc-100 px-1 pt-2">
            <label className="flex flex-col gap-1 text-xs font-medium text-zinc-700">
              Desde
              <input type="date" value={desde} max={hasta || undefined} onChange={(e) => onCambiar(e.target.value, hasta)} className="rounded-md border border-zinc-300 px-2 py-1 text-sm font-normal" />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-zinc-700">
              Hasta
              <input type="date" value={hasta} min={desde || undefined} onChange={(e) => onCambiar(desde, e.target.value)} className="rounded-md border border-zinc-300 px-2 py-1 text-sm font-normal" />
            </label>
          </div>
          <QuitarFiltro visible={!!(desde || hasta)} onQuitar={() => onCambiar('', '')} />
        </div>
      )}
    </Desplegable>
  )
}
