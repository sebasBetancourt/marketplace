import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { IconoTarjeta, Tarjeta } from '@/components/Tarjeta'

// Tarjeta de métrica del kit de admin: ícono y título, la cifra grande y,
// si hay serie, la mini gráfica de área al pie.
export function Metrica({
  icono,
  titulo,
  valor,
  pie,
  serie,
  tono = 'tinta',
  a,
  cargando,
}: {
  icono: LucideIcon
  titulo: string
  valor: ReactNode
  pie?: ReactNode
  serie?: number[]
  tono?: 'tinta' | 'marca'
  // Enlace al detalle (la tarjeta entera es clicable).
  a?: string
  cargando?: boolean
}) {
  const contenido = (
    <Tarjeta className={`flex h-full flex-col overflow-hidden ${a ? 'transition hover:shadow-popover' : ''}`}>
      <div className="flex items-center gap-2 px-4 pt-3 text-sm font-medium text-zinc-700">
        <IconoTarjeta icono={icono} tono={tono === 'marca' ? 'marca' : 'neutro'} />
        <span className="truncate">{titulo}</span>
      </div>
      <div className="px-4 pt-2 pb-3">
        {cargando ? (
          <div className="h-7 w-24 animate-pulse rounded bg-zinc-100" aria-label="Cargando" />
        ) : (
          <p className="font-titulo text-2xl font-bold tabular-nums text-zinc-900">{valor}</p>
        )}
        {pie && <p className="mt-0.5 text-xs text-zinc-500">{pie}</p>}
      </div>
      {serie && serie.length > 1 && <Sparkline valores={serie} tono={tono} />}
    </Tarjeta>
  )
  return a ? (
    <Link to={a} className="block rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marca">
      {contenido}
    </Link>
  ) : (
    contenido
  )
}

// Mini gráfica de área (SVG, sin librerías ni estilos en línea por la CSP).
export function Sparkline({ valores, tono = 'tinta' }: { valores: number[]; tono?: 'tinta' | 'marca' }) {
  const ancho = 300
  const alto = 56
  const max = Math.max(...valores)
  const min = Math.min(...valores)
  const rango = max - min || 1
  const puntos = valores.map((v, i) => [(i / (valores.length - 1)) * ancho, alto - 6 - ((v - min) / rango) * (alto - 14)] as const)
  // Curva suave: puntos de control a mitad de camino entre cada par.
  let linea = `M ${puntos[0][0]} ${puntos[0][1]}`
  for (let i = 1; i < puntos.length; i++) {
    const [x0, y0] = puntos[i - 1]
    const [x1, y1] = puntos[i]
    const mx = (x0 + x1) / 2
    linea += ` C ${mx} ${y0}, ${mx} ${y1}, ${x1} ${y1}`
  }
  const area = `${linea} L ${ancho} ${alto} L 0 ${alto} Z`
  const color = tono === 'marca' ? 'text-marca' : 'text-tinta'
  return (
    <svg viewBox={`0 0 ${ancho} ${alto}`} preserveAspectRatio="none" className={`mt-auto h-14 w-full ${color}`} aria-hidden="true">
      <path d={area} className="fill-current opacity-10" />
      <path d={linea} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

// Medidor de dona: la parte usada sobre el total, con la cifra al centro.
export function Medidor({ parte, total, centro, pie }: { parte: number; total: number; centro: ReactNode; pie?: ReactNode }) {
  const r = 42
  const c = 2 * Math.PI * r
  const fraccion = total > 0 ? Math.min(Math.max(parte / total, 0), 1) : 0
  return (
    <div className="relative size-32 shrink-0">
      <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden="true">
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth="10" className="stroke-zinc-100" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={`${fraccion * c} ${c}`}
          className="stroke-marca"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-titulo text-lg font-bold tabular-nums">{centro}</span>
        {pie && <span className="text-xs text-zinc-500">{pie}</span>}
      </div>
    </div>
  )
}
