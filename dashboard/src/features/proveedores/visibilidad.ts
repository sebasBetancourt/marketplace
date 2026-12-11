import type { EstadoProveedor, VisibilidadPrecios } from '@/features/proveedores/api'

export const visibilidades: Record<VisibilidadPrecios, { texto: string; ayuda: string }> = {
  publico: { texto: 'Todos', ayuda: 'Cualquier visitante ve tus precios, aunque no tenga cuenta.' },
  registrados: { texto: 'Solo ferreterías con cuenta', ayuda: 'Los visitantes ven "Ingresa para ver el precio".' },
  oculto: { texto: 'Nadie', ayuda: 'Se muestra "Precio a convenir" y el precio se acuerda en cada pedido.' },
}

export const estadosProveedor: Record<EstadoProveedor, { texto: string; tono: 'verde' | 'gris' | 'rojo' | 'amarillo' }> = {
  verificado: { texto: 'Activa', tono: 'verde' },
  pendiente: { texto: 'Pendiente', tono: 'amarillo' },
  suspendido: { texto: 'Suspendida', tono: 'rojo' },
}
