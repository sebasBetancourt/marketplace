import { Tag } from 'lucide-react'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'

export function ProductosPage() {
  return (
    <>
      <PageHeader titulo="Productos" icono={Tag} />
      <EstadoVacio
        icono={Tag}
        titulo="Agrega tus productos al catálogo"
        descripcion="Crea tus productos uno por uno o importa tu lista de precios en un archivo CSV. Apenas los publiques, las ferreterías los verán en la tienda."
        proximamente
      />
    </>
  )
}
