import { useState } from 'react'
import { Link } from 'react-router'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Selector } from '@/components/ui/Selector'
import { resumenPermisos, useAsignarPermisos, useModulos, usePerfiles } from '@/features/perfiles/api'
import { useSucursalActual } from '@/features/sucursales/contexto'
import type { UsuarioAdmin } from '@/features/usuarios/api'

// Perfil y sucursales de un miembro del equipo. Lo usan "Agregar usuario" y la
// ficha del usuario. perfilId null = permisos fijos del rol (gestiona pedidos);
// sucursales vacío = todas.
export function CamposPermisos({
  perfilId,
  onPerfil,
  sucursalIds,
  onSucursales,
}: {
  perfilId: number | null
  onPerfil: (id: number | null) => void
  sucursalIds: number[]
  onSucursales: (ids: number[]) => void
}) {
  const perfiles = usePerfiles()
  const modulos = useModulos()
  const { sucursales } = useSucursalActual()
  const todas = sucursalIds.length === 0
  const elegido = perfiles.data?.find((p) => p.id === perfilId)

  function alternar(id: number) {
    onSucursales(sucursalIds.includes(id) ? sucursalIds.filter((x) => x !== id) : [...sucursalIds, id])
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Selector
          etiqueta="Perfil"
          value={perfilId ?? ''}
          onChange={(e) => onPerfil(e.target.value ? Number(e.target.value) : null)}
          ayuda={
            elegido
              ? resumenPermisos(modulos.data ?? [], elegido.permisos)
              : 'Sin perfil gestiona pedidos y consulta stock y bonos, como hasta ahora.'
          }
        >
          <option value="">Sin perfil (gestiona pedidos)</option>
          {perfiles.data?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nombre}
            </option>
          ))}
        </Selector>
        <Link to="/perfiles" className="mt-1 inline-block text-xs font-medium text-marca-texto hover:underline">
          Administrar perfiles
        </Link>
      </div>

      {sucursales.length > 1 && (
        <fieldset className="flex flex-col gap-2 text-sm">
          <legend className="mb-1 font-medium text-zinc-800">Sucursales que puede ver</legend>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={todas}
              onChange={() => onSucursales(todas ? [sucursales[0].id] : [])}
              className="size-4 accent-tinta"
            />
            Todas (incluidas las que crees después)
          </label>
          {!todas &&
            sucursales.map((s) => (
              <label key={s.id} className="ml-6 flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={sucursalIds.includes(s.id)}
                  onChange={() => alternar(s.id)}
                  className="size-4 accent-tinta"
                />
                {s.nombre}
                {!s.activa && <span className="text-xs text-zinc-500">(desactivada)</span>}
              </label>
            ))}
        </fieldset>
      )}
    </div>
  )
}

// Tarjeta de la ficha del usuario: guarda perfil y sucursales.
export function TarjetaPermisos({ usuario: u }: { usuario: UsuarioAdmin }) {
  const asignar = useAsignarPermisos()
  const inicial = { perfil: u.perfil_id, sucursales: u.sucursales }
  const [v, setV] = useState(inicial)
  const [aviso, setAviso] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const cambiado = JSON.stringify(v) !== JSON.stringify(inicial)

  function guardar() {
    setAviso(null)
    setError(null)
    asignar.mutate(
      { id: u.id, perfil_id: v.perfil, sucursal_ids: v.sucursales },
      {
        onSuccess: (nuevo) => {
          setV({ perfil: nuevo.perfil_id, sucursales: nuevo.sucursales })
          setAviso('Permisos guardados. Aplican desde su siguiente acción, sin cerrar su sesión.')
        },
        onError: (e) => setError(e.message),
      },
    )
  }

  return (
    <Tarjeta className="flex flex-col gap-3 p-5">
      <h2 className="text-sm font-semibold">Permisos</h2>
      {aviso && !cambiado && <Alerta tipo="info">{aviso}</Alerta>}
      {error && <Alerta tipo="error">{error}</Alerta>}
      <CamposPermisos
        perfilId={v.perfil}
        onPerfil={(perfil) => setV((x) => ({ ...x, perfil }))}
        sucursalIds={v.sucursales}
        onSucursales={(sucursales) => setV((x) => ({ ...x, sucursales }))}
      />
      <Boton variante="secundario" onClick={guardar} cargando={asignar.isPending} disabled={!cambiado}>
        Guardar permisos
      </Boton>
    </Tarjeta>
  )
}
