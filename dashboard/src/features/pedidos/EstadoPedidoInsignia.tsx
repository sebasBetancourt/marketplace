import { Insignia } from '@/components/ui/Insignia'
import type { EstadoPedido } from '@/features/pedidos/api'
import { estados } from '@/features/pedidos/estados'

export function EstadoPedidoInsignia({ estado }: { estado: EstadoPedido }) {
  return <Insignia tono={estados[estado].tono}>{estados[estado].texto}</Insignia>
}
