import { useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, UsersRound } from 'lucide-react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { Insignia } from '@/components/ui/Insignia'
import { Selector } from '@/components/ui/Selector'
import { useUsuario } from '@/features/auth/contexto'
import { TarjetaPermisos } from '@/features/perfiles/PermisosUsuario'
import { etiquetaRol } from '@/features/auth/roles'
import { useProveedores } from '@/features/proveedores/api'
import {
  useActivarUsuario,
  useCambiarRol,
  useCerrarSesiones,
  useDesactivarUsuario,
  useEditarUsuario,
  useQuitar2FA,
  useResetearPassword,
  useRoles,
  useUsuarioAdmin,
  type UsuarioAdmin,
} from '@/features/usuarios/api'
import { esErrorApi } from '@/lib/api/errores'
import { formatoFechaHora } from '@/lib/fecha'
import { generarTemporal } from '@/lib/password'
import type { components } from '@/lib/api/schema'

type Rol = components['schemas']['Rol']

export function UsuarioPage() {
  const { id } = useParams()
  const consulta = useUsuarioAdmin(Number(id))
  const location = useLocation()
  const navigate = useNavigate()
  const [llegada] = useState(() => location.state as { password?: string } | null)
  useEffect(() => {
    if (location.state) navigate(location.pathname, { replace: true, state: null })
  }, [location, navigate])

  if (consulta.isError) {
    return (
      <>
        <Volver />
        {esErrorApi(consulta.error, 404) ? (
          <EstadoVacio
            icono={UsersRound}
            titulo="No encontramos este usuario"
            descripcion="Puede que el enlace esté incompleto o que no esté en tu equipo."
          />
        ) : (
          <Alerta tipo="error">No pudimos cargar el usuario. {consulta.error.message}</Alerta>
        )}
      </>
    )
  }
  if (!consulta.data) {
    return (
      <>
        <Volver />
        <div className="h-64 animate-pulse rounded-xl bg-white" aria-label="Cargando usuario" />
      </>
    )
  }
  return <Detalle usuario={consulta.data} passwordInicial={llegada?.password} />
}

function Volver() {
  return (
    <Link to="/usuarios" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
      <ArrowLeft className="size-4" aria-hidden="true" /> Usuarios
    </Link>
  )
}

function Detalle({ usuario: u, passwordInicial }: { usuario: UsuarioAdmin; passwordInicial?: string }) {
  const yo = useUsuario()
  const esMismo = yo.id === u.id
  const esSuperadmin = yo.rol === 'superadmin'
  const editar = useEditarUsuario(u.id)
  const cambiarRol = useCambiarRol(u.id)
  const activar = useActivarUsuario(u.id)
  const desactivar = useDesactivarUsuario(u.id)
  const resetear = useResetearPassword(u.id)
  const sesiones = useCerrarSesiones(u.id)
  const quitar2fa = useQuitar2FA(u.id)
  const roles = useRoles()
  const proveedores = useProveedores({ pagina: 1 })

  const [nombre, setNombre] = useState(u.nombre)
  const [email, setEmail] = useState(u.email ?? '')
  const [telefono, setTelefono] = useState(u.telefono ?? '')
  const [rol, setRol] = useState<Rol>(u.rol)
  const [proveedorId, setProveedorId] = useState(u.proveedor_id ? String(u.proveedor_id) : '')
  const [aviso, setAviso] = useState<string | null>(passwordInicial ? null : null)
  const [temporal, setTemporal] = useState<string | null>(passwordInicial ?? null)
  const [error, setError] = useState<string | null>(null)

  const asignables = (roles.data ?? []).filter((r) => r.asignable)
  const pideDistribuidora = esSuperadmin && (rol === 'proveedor' || rol === 'operador_pedidos')

  function mensajeConflicto(err: unknown) {
    if (esErrorApi(err, 409) && err.codigo === 'sobre_si_mismo') return 'No puedes hacer esto sobre tu propia cuenta.'
    if (esErrorApi(err, 409) && err.codigo === 'ultimo_superadmin') return 'Debe quedar al menos un superadmin activo.'
    return err instanceof Error ? err.message : 'Ocurrió un error.'
  }

  function guardarDatos(e: FormEvent) {
    e.preventDefault()
    setError(null)
    editar.mutate(
      { nombre, email, telefono },
      {
        onSuccess: () => setAviso('Datos guardados.'),
        onError: (err) => setError(mensajeConflicto(err)),
      },
    )
  }

  function guardarRol(e: FormEvent) {
    e.preventDefault()
    setError(null)
    cambiarRol.mutate(
      {
        rol,
        proveedor_id: pideDistribuidora && proveedorId ? Number(proveedorId) : null,
      },
      {
        onSuccess: () => setAviso('Rol actualizado. Se cerraron sus sesiones.'),
        onError: (err) => setError(mensajeConflicto(err)),
      },
    )
  }

  return (
    <>
      <Volver />
      <PageHeader
        titulo={u.nombre}
        icono={UsersRound}
        acciones={<Insignia tono={u.activo ? 'verde' : 'rojo'}>{u.activo ? 'Activo' : 'Inactivo'}</Insignia>}
      />

      <div className="mb-4 flex flex-col gap-2 empty:hidden">
        {temporal && (
          <Alerta tipo="info">
            Contraseña temporal (cópiala ahora; no se vuelve a mostrar):{' '}
            <strong className="font-mono tracking-wide">{temporal}</strong>
          </Alerta>
        )}
        {aviso && <Alerta tipo="info">{aviso}</Alerta>}
        {error && <Alerta tipo="error">{error}</Alerta>}
        {u.debe_cambiar_password && !temporal && (
          <Alerta tipo="aviso">Debe cambiar la contraseña al ingresar.</Alerta>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_20rem] lg:items-start">
        <form onSubmit={guardarDatos} className="flex flex-col gap-4">
          <Tarjeta className="flex flex-col gap-4 p-5">
            <h2 className="text-sm font-semibold">Datos</h2>
            <Campo etiqueta="Nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={120} />
            <Campo etiqueta="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <Campo etiqueta="Celular" value={telefono} onChange={(e) => setTelefono(e.target.value)} />
            <Boton type="submit" cargando={editar.isPending}>
              Guardar
            </Boton>
          </Tarjeta>
        </form>

        <div className="flex flex-col gap-4">
          <Tarjeta className="p-5 text-sm">
            <h2 className="mb-3 font-semibold">Cuenta</h2>
            <dl className="flex flex-col gap-2 text-zinc-700">
              <div>
                2FA: {u.dos_pasos ? 'Activo' : 'No'}
              </div>
              <div>Último acceso: {u.ultimo_acceso_en ? formatoFechaHora(u.ultimo_acceso_en) : 'Nunca'}</div>
              <div>Creado: {formatoFechaHora(u.creado_en)}</div>
            </dl>
          </Tarjeta>

          {yo.rol === 'proveedor' && u.rol === 'operador_pedidos' && !esMismo && <TarjetaPermisos usuario={u} />}

          {!esMismo && (
            <form onSubmit={guardarRol}>
              <Tarjeta className="flex flex-col gap-3 p-5">
                <h2 className="text-sm font-semibold">Rol</h2>
                <Selector etiqueta="Rol" value={rol} onChange={(e) => setRol(e.target.value as Rol)}>
                  {!asignables.some((r) => r.rol === u.rol) && <option value={u.rol}>{etiquetaRol[u.rol]}</option>}
                  {asignables.map((r) => (
                    <option key={r.rol} value={r.rol}>
                      {etiquetaRol[r.rol]}
                    </option>
                  ))}
                </Selector>
                {pideDistribuidora && (
                  <Selector etiqueta="Distribuidora" value={proveedorId} onChange={(e) => setProveedorId(e.target.value)}>
                    <option value="">Elige una distribuidora</option>
                    {(proveedores.data?.items ?? []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nombre}
                      </option>
                    ))}
                  </Selector>
                )}
                <Boton type="submit" variante="secundario" cargando={cambiarRol.isPending}>
                  Cambiar rol
                </Boton>
              </Tarjeta>
            </form>
          )}

          {!esMismo && (
            <Tarjeta className="flex flex-col gap-2 p-5">
              <h2 className="mb-1 text-sm font-semibold">Acciones</h2>
              {u.activo ? (
                <Boton
                  variante="secundario"
                  cargando={desactivar.isPending}
                  onClick={() => {
                    if (!confirm(`¿Desactivar a ${u.nombre}? Se cerrarán todas sus sesiones.`)) return
                    setError(null)
                    desactivar.mutate(undefined, {
                      onSuccess: () => setAviso('Cuenta desactivada. Sesiones cerradas.'),
                      onError: (err) => setError(mensajeConflicto(err)),
                    })
                  }}
                >
                  Desactivar
                </Boton>
              ) : (
                <Boton
                  variante="secundario"
                  cargando={activar.isPending}
                  onClick={() => {
                    if (!confirm(`¿Activar a ${u.nombre}?`)) return
                    setError(null)
                    activar.mutate(undefined, {
                      onSuccess: () => setAviso('Cuenta activada.'),
                      onError: (err) => setError(mensajeConflicto(err)),
                    })
                  }}
                >
                  Activar
                </Boton>
              )}
              <Boton
                variante="secundario"
                cargando={resetear.isPending}
                onClick={() => {
                  if (!confirm(`¿Restablecer la contraseña de ${u.nombre}? Se cerrarán sus sesiones.`)) return
                  const nueva = generarTemporal()
                  setError(null)
                  resetear.mutate(nueva, {
                    onSuccess: () => {
                      setTemporal(nueva)
                      setAviso(null)
                    },
                    onError: (err) => setError(mensajeConflicto(err)),
                  })
                }}
              >
                Restablecer contraseña
              </Boton>
              <Boton
                variante="secundario"
                cargando={sesiones.isPending}
                onClick={() => {
                  if (!confirm(`¿Cerrar todas las sesiones de ${u.nombre}?`)) return
                  setError(null)
                  sesiones.mutate(undefined, {
                    onSuccess: (r) => setAviso(`Se cerraron ${r.cerradas} sesión(es).`),
                    onError: (err) => setError(mensajeConflicto(err)),
                  })
                }}
              >
                Cerrar todas las sesiones
              </Boton>
              {u.dos_pasos && (
                <Boton
                  variante="secundario"
                  cargando={quitar2fa.isPending}
                  onClick={() => {
                    if (!confirm(`¿Quitar el 2FA de ${u.nombre}? Se cerrarán sus sesiones.`)) return
                    setError(null)
                    quitar2fa.mutate(undefined, {
                      onSuccess: () => setAviso('2FA desactivado.'),
                      onError: (err) => setError(mensajeConflicto(err)),
                    })
                  }}
                >
                  Quitar 2FA
                </Boton>
              )}
            </Tarjeta>
          )}
        </div>
      </div>
    </>
  )
}
