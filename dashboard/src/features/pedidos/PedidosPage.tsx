import { Inbox } from 'lucide-react'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'

export function PedidosPage() {
  return (
    <>
      <PageHeader titulo="Pedidos" icono={Inbox} />
      <EstadoVacio
        icono={Inbox}
        titulo="Aquí llegarán los pedidos de las ferreterías"
        descripcion="Cuando una ferretería envíe un pedido desde la tienda, lo verás aquí para acordar el precio, confirmarlo y marcarlo como entregado."
        proximamente
      />
    </>
  )
}
