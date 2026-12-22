import type { ClaveInforme } from '@/features/informes/api'

export const descripcionInforme: Record<ClaveInforme, string> = {
  ventas: 'Lo vendido (comercial) o lo reportado a la DIAN (fiscal), por día, cliente, producto, vendedor o sucursal.',
  recaudo: 'Lo que entró por medio de pago, cuenta bancaria y origen.',
  caja: 'Saldos de cada caja y cuenta en el rango, y los turnos con su diferencia al cierre.',
  egresos: 'Egresos y compras por categoría o tercero, deducibles y no deducibles.',
  movimientos: 'Todo en orden: dinero, documentos electrónicos y compras.',
  cartera: 'Lo que te debían a una fecha de corte, por edades de vencimiento.',
  iva: 'IVA generado en ventas y descontable en compras, por tarifa.',
  rechazados: 'Facturas, notas y documentos soporte rechazados o sin respuesta.',
}

export const textoAgrupar: Record<string, string> = {
  dia: 'Por día',
  cliente: 'Por cliente',
  producto: 'Por producto',
  vendedor: 'Por vendedor',
  sucursal: 'Por sucursal',
  categoria: 'Por categoría',
  tercero: 'Por tercero',
  detalle: 'Detalle (cada línea)',
}

const dia = (d: Date) => d.toISOString().slice(0, 10)

// Atajos de rango (en hora local; la API cuenta los días en hora de Colombia).
export function rangos(): { clave: string; texto: string; desde: string; hasta: string }[] {
  const hoy = new Date()
  const y = hoy.getFullYear()
  const m = hoy.getMonth()
  const local = (a: number, b: number, c: number) => dia(new Date(Date.UTC(a, b, c)))
  return [
    { clave: 'mes', texto: 'Este mes', desde: local(y, m, 1), hasta: local(y, m, hoy.getDate()) },
    { clave: 'anterior', texto: 'Mes pasado', desde: local(y, m - 1, 1), hasta: local(y, m, 0) },
    { clave: 'anio', texto: 'Este año', desde: local(y, 0, 1), hasta: local(y, m, hoy.getDate()) },
  ]
}
