import type { EstadoPedido } from '@/features/pedidos/api'

// Cómo ve la distribuidora cada estado y qué botón lleva a él.
export const estados: Record<EstadoPedido, { texto: string; tono: 'verde' | 'gris' | 'rojo' | 'amarillo'; accion?: string }> = {
  pendiente: { texto: 'Nuevo', tono: 'amarillo' },
  en_negociacion: { texto: 'En negociación', tono: 'amarillo', accion: 'Pasar a negociación' },
  confirmado: { texto: 'Confirmado', tono: 'verde', accion: 'Confirmar pedido' },
  entregado: { texto: 'Entregado', tono: 'gris', accion: 'Marcar como entregado' },
  cancelado: { texto: 'Cancelado por la ferretería', tono: 'gris' },
  rechazado: { texto: 'Rechazado', tono: 'rojo', accion: 'Rechazar' },
  fallido: { texto: 'Con error', tono: 'rojo' },
}
