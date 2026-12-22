import type { SoporteCompra } from '@/features/compras/api'

export const textoSoporte: Record<SoporteCompra, string> = {
  factura_proveedor: 'Factura del proveedor',
  documento_soporte: 'Documento soporte',
}

// Retenciones que se practican al comprar (las de Factus).
export const retenciones = [
  { codigo: '06', texto: 'Retención en la fuente', ayuda: 'Sobre la base' },
  { codigo: '05', texto: 'Retención de IVA', ayuda: 'Sobre el IVA' },
  { codigo: '07', texto: 'Retención de ICA', ayuda: 'Sobre la base' },
] as const

export function textoRetencion(codigo: string) {
  return retenciones.find((r) => r.codigo === codigo)?.texto ?? codigo
}

// 250 → "2,50 %"
export function textoTarifa(centesimas: number) {
  return `${(centesimas / 100).toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`
}

// "2,5" o "2.5" → 250
export function leerTarifa(texto: string): number | null {
  const n = Number(texto.replace(',', '.'))
  if (!texto.trim() || !Number.isFinite(n) || n <= 0 || n > 100) return null
  return Math.round(n * 100)
}
