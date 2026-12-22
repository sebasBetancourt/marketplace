import type { OrigenMovimiento } from '@/features/caja/api'

export const textoOrigen: Record<OrigenMovimiento, string> = {
  venta: 'Venta de mostrador',
  anulacion_venta: 'Venta anulada',
  devolucion: 'Devolución',
  recibo: 'Recibo de caja',
  anulacion_recibo: 'Recibo anulado',
  cobro_pedido: 'Cobro de pedido',
  ingreso: 'Otro ingreso',
  anulacion_ingreso: 'Ingreso anulado',
  egreso: 'Egreso',
  anulacion_egreso: 'Egreso anulado',
  traslado: 'Traslado con el banco',
  saldo_inicial: 'Saldo inicial',
  cobro_factura: 'Cobro de factura',
  anulacion_cobro_factura: 'Factura descartada',
  devolucion_saldo_favor: 'Devolución de saldo a favor',
}

// "-$ 9.000" queda raro: el signo va antes del símbolo.
export function conSigno(valor: number, formato: (v: number) => string) {
  return valor < 0 ? `−${formato(-valor)}` : `+${formato(valor)}`
}

// Valor de un campo de pesos mientras se escribe: solo dígitos, como número.
export function soloPesos(texto: string) {
  const limpio = texto.replace(/\D/g, '').slice(0, 12)
  return limpio === '' ? null : Number(limpio)
}
