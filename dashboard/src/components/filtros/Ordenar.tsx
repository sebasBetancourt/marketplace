import { ArrowUpDown } from 'lucide-react'
import { Desplegable } from '@/components/filtros/Desplegable'
import { Opciones, type Opcion } from '@/components/filtros/Opciones'

// "Ordenar ▾" con las formas de ordenar la lista; la primera es la de siempre
// y no se marca como filtro activo.
export function Ordenar({ opciones, valor, onCambiar }: { opciones: Opcion[]; valor: string; onCambiar: (v: string) => void }) {
  const actual = opciones.find((o) => o.valor === valor) ?? opciones[0]
  return (
    <Desplegable
      etiqueta="Ordenar"
      resumen={actual.valor === opciones[0].valor ? undefined : actual.texto}
      icono={<ArrowUpDown className="size-4 text-zinc-500" aria-hidden="true" />}
      alinear="derecha"
    >
      {(cerrar) => (
        <Opciones
          titulo="Ordenar por"
          opciones={opciones}
          valor={actual.valor}
          onCambiar={(v) => {
            onCambiar(v === opciones[0].valor ? '' : v)
            cerrar()
          }}
        />
      )}
    </Desplegable>
  )
}
