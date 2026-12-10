import { UserRound } from 'lucide-react'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'

export function ClientesPage() {
  return (
    <>
      <PageHeader titulo="Clientes" icono={UserRound} />
      <EstadoVacio
        icono={UserRound}
        titulo="Aquí verás a tus ferreterías"
        descripcion="Cada ferretería que se registre en la tienda quedará en esta lista, con sus datos de contacto y sus pedidos."
        proximamente
      />
    </>
  )
}
