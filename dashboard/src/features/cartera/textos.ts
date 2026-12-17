import type { CuentaEstado } from '@/features/cartera/api'
import type { SubpedidoPanel } from '@/features/pedidos/api'

export const textoEstadoCuenta: Record<CuentaEstado['estado'], { texto: string; tono: 'verde' | 'gris' | 'rojo' | 'amarillo' }> = {
  por_entregar: { texto: 'Por entregar', tono: 'gris' },
  al_dia: { texto: 'Al día', tono: 'verde' },
  vencida: { texto: 'Vencida', tono: 'rojo' },
  pagada: { texto: 'Pagada', tono: 'gris' },
  anulada: { texto: 'Anulada', tono: 'gris' },
}

// Las fechas de cartera son días (sin hora): se muestran en UTC para no correrse un día.
const fecha = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
export function formatoDia(iso: string) {
  return fecha.format(new Date(iso))
}

// "Pedido #12" o "Factura F-1 (Siscontri)".
export function nombreCuenta(c: Pick<CuentaEstado, 'pedido_id' | 'numero_externo'>) {
  if (c.pedido_id !== null) return `Pedido #${c.pedido_id}`
  return `Factura ${c.numero_externo ?? ''} (saldo inicial)`
}

export function diasVencida(venceEn: string, hoy: string) {
  return Math.round((Date.parse(hoy.slice(0, 10)) - Date.parse(venceEn.slice(0, 10))) / 86_400_000)
}

export type Venta = { forma: 'contado' | 'credito'; plazo: string }

// Lo que sugiere la condición del cliente en la sucursal al confirmar.
export function ventaInicial(sub: SubpedidoPanel): Venta {
  return { forma: sub.condicion.forma_pago, plazo: String(sub.condicion.plazo_dias) }
}

// Hoy en Colombia (AAAA-MM-DD), como lo calcula la API.
export function hoyColombia() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date())
}

export const textoMovimientoFavor: Record<string, string> = {
  excedente: 'Sobrante de un pago',
  anticipo: 'Anticipo',
  aplicacion: 'Aplicado a una cuenta',
  devolucion: 'Devuelto',
  saldo_inicial: 'Saldo inicial',
  reversion: 'Reversión (recibo anulado)',
}
