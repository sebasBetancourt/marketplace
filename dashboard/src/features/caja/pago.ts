import type { PagoCaja } from '@/features/caja/api'

// Cómo se paga (o se cobra) un total: efectivo, transferencia o los dos a la vez
// (docs/plan-fase5-mostrador-caja.md, D6). Lo usan el mostrador y la entrega de
// un pedido de contado.
export type Pago = {
  modo: 'efectivo' | 'transferencia' | 'mixto'
  cuenta: string // id de la cuenta bancaria
  efectivo: number | null // en mixto, la parte en efectivo
  recibido: number | null // lo que entregó el cliente, para las vueltas
}

export const pagoInicial: Pago = { modo: 'efectivo', cuenta: '', efectivo: null, recibido: null }

// pagosDe arma lo que se manda a la API, o dice qué falta.
export function pagosDe(p: Pago, total: number): { pagos: PagoCaja[] } | { error: string } {
  const cuenta = Number(p.cuenta) || null
  if (p.modo !== 'efectivo' && !cuenta) return { error: 'Elige la cuenta de la transferencia' }
  if (p.modo === 'efectivo') return { pagos: [{ medio: 'efectivo', valor: total }] }
  if (p.modo === 'transferencia') return { pagos: [{ medio: 'transferencia', cuenta_bancaria_id: cuenta, valor: total }] }
  const enEfectivo = p.efectivo ?? 0
  if (enEfectivo <= 0 || enEfectivo >= total) return { error: 'La parte en efectivo debe ser mayor que cero y menor que el total' }
  return {
    pagos: [
      { medio: 'efectivo', valor: enEfectivo },
      { medio: 'transferencia', cuenta_bancaria_id: cuenta, valor: total - enEfectivo },
    ],
  }
}

// La parte que se cobra en efectivo (para las vueltas).
export function enEfectivo(p: Pago, total: number) {
  return p.modo === 'efectivo' ? total : p.modo === 'mixto' ? (p.efectivo ?? 0) : 0
}
