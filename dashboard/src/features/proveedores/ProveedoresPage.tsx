import { Store } from 'lucide-react'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'

export function ProveedoresPage() {
  return (
    <>
      <PageHeader titulo="Proveedores" icono={Store} />
      <EstadoVacio
        icono={Store}
        titulo="Administra las distribuidoras"
        descripcion="Revisa las distribuidoras que venden en la tienda, cómo muestran sus precios y suspende a las que incumplan las reglas."
        proximamente
      />
    </>
  )
}
