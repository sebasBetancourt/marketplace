import { Selector } from '@/components/ui/Selector'
import { useSucursalActual } from '@/features/sucursales/contexto'

// Sucursal donde se crea o importa algo. Solo se muestra si el usuario ve más
// de una; si no, la API usa la única (o la principal).
export function CampoSucursal({
  valor,
  onCambiar,
  ayuda,
  error,
}: {
  valor: number | undefined
  onCambiar: (id: number) => void
  ayuda?: string
  error?: string
}) {
  const { sucursales } = useSucursalActual()
  const activas = sucursales.filter((s) => s.activa || s.id === valor)
  if (activas.length < 2) return null
  return (
    <Selector
      etiqueta="Sucursal"
      value={valor ?? ''}
      onChange={(e) => onCambiar(Number(e.target.value))}
      ayuda={ayuda}
      error={error}
    >
      {activas.map((s) => (
        <option key={s.id} value={s.id}>
          {s.nombre}
          {s.es_principal ? ' (principal)' : ''}
        </option>
      ))}
    </Selector>
  )
}
