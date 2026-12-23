import type { ReactNode } from 'react'
import { Desplegable } from '@/components/filtros/Desplegable'
import { Opciones, QuitarFiltro, type Opcion } from '@/components/filtros/Opciones'

// Filtro de una sola opción en su desplegable: elegir cierra el panel; "Quitar
// filtro" vuelve a todos. valor '' = sin filtro.
export function FiltroOpcion({
  etiqueta,
  titulo,
  opciones,
  valor,
  onCambiar,
  icono,
}: {
  etiqueta: string
  titulo?: string
  opciones: Opcion[]
  valor: string
  onCambiar: (v: string) => void
  icono?: ReactNode
}) {
  return (
    <Desplegable etiqueta={etiqueta} resumen={opciones.find((o) => o.valor === valor)?.texto} icono={icono}>
      {(cerrar) => (
        <>
          <div className="max-h-72 overflow-y-auto">
            <Opciones
              titulo={titulo}
              opciones={opciones}
              valor={valor}
              onCambiar={(v) => {
                onCambiar(v)
                cerrar()
              }}
            />
          </div>
          <QuitarFiltro
            visible={!!valor}
            onQuitar={() => {
              onCambiar('')
              cerrar()
            }}
          />
        </>
      )}
    </Desplegable>
  )
}
