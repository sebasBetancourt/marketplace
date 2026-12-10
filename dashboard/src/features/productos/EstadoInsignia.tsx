import { Insignia } from '@/components/ui/Insignia'
import type { EstadoProducto } from '@/features/productos/api'

const textos: Record<EstadoProducto, { texto: string; tono: 'verde' | 'gris' | 'rojo' }> = {
  activo: { texto: 'Activo', tono: 'verde' },
  inactivo: { texto: 'Inactivo', tono: 'gris' },
  bloqueado: { texto: 'Bloqueado', tono: 'rojo' },
}

export function EstadoInsignia({ estado }: { estado: EstadoProducto }) {
  const { texto, tono } = textos[estado]
  return <Insignia tono={tono}>{texto}</Insignia>
}
