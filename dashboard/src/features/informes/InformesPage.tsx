import { ArrowLeftRight, BarChart3, Banknote, ChevronRight, CircleX, Landmark, Percent, Receipt, TrendingUp, Wallet, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { IconoTarjeta, Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { useInformesDisponibles, type ClaveInforme } from '@/features/informes/api'
import { descripcionInforme } from '@/features/informes/textos'

const iconos: Record<ClaveInforme, LucideIcon> = {
  ventas: TrendingUp,
  recaudo: Landmark,
  caja: Banknote,
  egresos: Receipt,
  movimientos: ArrowLeftRight,
  cartera: Wallet,
  iva: Percent,
  rechazados: CircleX,
}

// Informes (fase 9): los que el perfil puede ver, según los módulos de sus datos.
export function InformesPage() {
  const consulta = useInformesDisponibles()
  const items = consulta.data?.items
  return (
    <>
      <PageHeader titulo="Informes" icono={BarChart3} />
      {consulta.isError && <Alerta tipo="error">No pudimos cargar los informes. {consulta.error.message}</Alerta>}
      {!items ? (
        <div className="h-40 animate-pulse rounded-xl bg-white" aria-label="Cargando" />
      ) : items.length === 0 ? (
        <EstadoVacio icono={BarChart3} titulo="Sin informes" descripcion="Tu perfil no tiene acceso a los datos de ningún informe." />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {items.map((i) => (
            <Link key={i.clave} to={`/informes/${i.clave}`} className="group">
              <Tarjeta className="flex h-full items-center justify-between gap-3 p-4 transition group-hover:shadow-popover">
                <IconoTarjeta icono={iconos[i.clave]} />
                <span className="flex-1">
                  <span className="block text-sm font-semibold">{i.titulo}</span>
                  <span className="block text-xs text-zinc-600">{descripcionInforme[i.clave]}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-zinc-400" aria-hidden="true" />
              </Tarjeta>
            </Link>
          ))}
        </div>
      )}
      {consulta.data && !consulta.data.exportar && items && items.length > 0 && (
        <p className="mt-3 text-xs text-zinc-500">Tu perfil puede ver los informes, pero no descargarlos en CSV.</p>
      )}
    </>
  )
}
