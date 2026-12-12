import type { ReglaBono } from '@/features/bonos/api'

// 1500 → "15 %"; 1250 → "12,5 %".
export function porcentaje(bp: number) {
  return `${(bp / 100).toLocaleString('es-CO', { maximumFractionDigits: 2 })} %`
}

// "Martillo de uña (M-1)", "Categoría: Martillos" o "Todo tu catálogo".
export function aplicaA(r: Pick<ReglaBono, 'alcance' | 'producto_nombre' | 'producto_sku' | 'categoria_nombre'>) {
  if (r.alcance === 'producto') return `${r.producto_nombre ?? 'Producto'}${r.producto_sku ? ` (${r.producto_sku})` : ''}`
  if (r.alcance === 'categoria') return `Categoría: ${r.categoria_nombre ?? '—'}`
  return 'Todo tu catálogo'
}

// "Desde hoy", "15 dic. 2026 – 31 ene. 2027", "Desde 15 dic. 2026".
const fecha = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
export function vigencia(desde: string, hasta: string | null) {
  const d = fecha.format(new Date(desde))
  return hasta ? `${d} – ${fecha.format(new Date(hasta))}` : `Desde ${d}`
}

export function vence(dias: number | null) {
  return dias === null ? 'No vence' : dias === 1 ? '1 día' : `${dias} días`
}

// Bono que gana una línea: valor sin IVA × porcentaje, redondeado hacia abajo (igual que la API).
export function bonoDeLinea(precioSinIva: number, cantidad: number, bp: number) {
  return Math.floor((precioSinIva * cantidad * bp) / 10000)
}
