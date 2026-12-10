import { Boxes } from 'lucide-react'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'

export function StockPage() {
  return (
    <>
      <PageHeader titulo="Stock" icono={Boxes} />
      <EstadoVacio
        icono={Boxes}
        titulo="Lleva el control de tu inventario"
        descripcion="Ajusta las existencias de cada producto y revisa el historial de entradas y salidas. Las ferreterías nunca ven tu stock."
        proximamente
      />
    </>
  )
}
