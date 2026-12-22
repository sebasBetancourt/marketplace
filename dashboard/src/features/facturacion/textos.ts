import type { EstadoDocumento, TipoDocumento } from '@/features/facturacion/api'

export const textoTipo: Record<TipoDocumento, string> = {
  factura: 'Factura',
  nota_credito: 'Nota crédito',
  nota_debito: 'Nota débito',
  documento_soporte: 'Documento soporte',
  nota_ajuste: 'Nota de ajuste',
}

export const textoEstado: Record<EstadoDocumento, { texto: string; tono: 'verde' | 'gris' | 'rojo' | 'amarillo' }> = {
  enviando: { texto: 'Enviando', tono: 'amarillo' },
  validada: { texto: 'Validada', tono: 'verde' },
  rechazada: { texto: 'Rechazada', tono: 'rojo' },
  descartada: { texto: 'Descartada', tono: 'gris' },
}

// Conceptos de corrección de la DIAN.
export const conceptosCredito = [
  { valor: 1, texto: 'Devolución de productos' },
  { valor: 2, texto: 'Anulación de la factura' },
  { valor: 3, texto: 'Rebaja o descuento' },
  { valor: 4, texto: 'Ajuste de precio' },
]

export const conceptosDebito = [
  { valor: 2, texto: 'Gastos por cobrar (fletes…)' },
  { valor: 3, texto: 'Cambio del valor' },
  { valor: 4, texto: 'Otros' },
]

// Nota de ajuste al documento soporte (fase 8).
export const conceptosAjuste = [
  { valor: 1, texto: 'Devolución al vendedor' },
  { valor: 2, texto: 'Anulación del documento soporte' },
  { valor: 3, texto: 'Rebaja o descuento' },
  { valor: 4, texto: 'Ajuste de precio' },
  { valor: 5, texto: 'Otros' },
]

export function textoConcepto(tipo: TipoDocumento, concepto: number) {
  const lista = tipo === 'nota_credito' ? conceptosCredito : tipo === 'nota_ajuste' ? conceptosAjuste : conceptosDebito
  return lista.find((c) => c.valor === concepto)?.texto ?? ''
}
