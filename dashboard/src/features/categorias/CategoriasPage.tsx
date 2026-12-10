import { LayoutGrid } from 'lucide-react'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'

export function CategoriasPage() {
  return (
    <>
      <PageHeader titulo="Categorías" icono={LayoutGrid} />
      <EstadoVacio
        icono={LayoutGrid}
        titulo="Organiza el catálogo en categorías"
        descripcion="Las categorías son las mismas para todos los proveedores. Así las ferreterías encuentran y comparan productos parecidos."
        proximamente
      />
    </>
  )
}
