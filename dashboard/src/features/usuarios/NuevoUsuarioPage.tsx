import { useState, type FormEvent } from 'react'
import { ArrowLeft, UsersRound } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { Selector } from '@/components/ui/Selector'
import { useUsuario } from '@/features/auth/contexto'
import { etiquetaRol } from '@/features/auth/roles'
import { CamposPermisos } from '@/features/perfiles/PermisosUsuario'
import { useAsignarPermisos } from '@/features/perfiles/api'
import { useProveedores } from '@/features/proveedores/api'
import { useCrearUsuario, useRoles } from '@/features/usuarios/api'
import { esErrorApi } from '@/lib/api/errores'
import { generarTemporal } from '@/lib/password'
import type { components } from '@/lib/api/schema'

type Rol = components['schemas']['Rol']

export function NuevoUsuarioPage() {
  const navigate = useNavigate()
  const yo = useUsuario()
  const crear = useCrearUsuario()
  const roles = useRoles()
  const proveedores = useProveedores({ pagina: 1 })
  const esSuperadmin = yo.rol === 'superadmin'

  const [nombre, setNombre] = useState('')
  const [email, setEmail] = useState('')
  const [telefono, setTelefono] = useState('')
  const [rol, setRol] = useState<Rol | ''>('')
  const [proveedorId, setProveedorId] = useState('')
  const [password] = useState(() => generarTemporal())
  // Miembro del equipo de la propia cuenta: perfil y sucursales desde el alta.
  const asignar = useAsignarPermisos()
  const [perfilId, setPerfilId] = useState<number | null>(null)
  const [sucursalIds, setSucursalIds] = useState<number[]>([])
  const [errores, setErrores] = useState<Record<string, string>>({})

  const asignables = (roles.data ?? []).filter((r) => r.asignable)
  const pideDistribuidora = esSuperadmin && (rol === 'proveedor' || rol === 'operador_pedidos')
  const pidePermisos = yo.rol === 'proveedor' && rol === 'operador_pedidos'

  function enviar(e: FormEvent) {
    e.preventDefault()
    setErrores({})
    if (!rol) {
      setErrores({ rol: 'Elige un rol' })
      return
    }
    crear.mutate(
      {
        nombre,
        email: email || undefined,
        telefono: telefono || undefined,
        password,
        rol,
        proveedor_id: pideDistribuidora && proveedorId ? Number(proveedorId) : null,
      },
      {
        onSuccess: (u) => {
          const ir = () => navigate(`/usuarios/${u.id}`, { replace: true, state: { password } })
          if (!pidePermisos || (perfilId === null && sucursalIds.length === 0)) return ir()
          // Si los permisos fallan, el usuario ya existe: se ajustan en su ficha.
          asignar.mutate({ id: u.id, perfil_id: perfilId, sucursal_ids: sucursalIds }, { onSettled: ir })
        },
        onError: (err) => {
          if (esErrorApi(err) && err.campo) setErrores({ [err.campo]: err.message })
          else setErrores({ general: err.message })
        },
      },
    )
  }

  return (
    <form onSubmit={enviar} noValidate className="mx-auto max-w-xl">
      <Link to="/usuarios" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
        <ArrowLeft className="size-4" aria-hidden="true" /> Usuarios
      </Link>
      <PageHeader titulo="Agregar usuario" icono={UsersRound} acciones={<Boton type="submit" cargando={crear.isPending || asignar.isPending}>Crear usuario</Boton>} />

      {errores.general && (
        <div className="mb-4">
          <Alerta tipo="error">{errores.general}</Alerta>
        </div>
      )}

      <Tarjeta className="flex flex-col gap-4 p-5">
        <Campo
          etiqueta="Nombre"
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          maxLength={120}
          error={errores.nombre}
          autoFocus
        />
        <Campo
          etiqueta="Email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={errores.email}
          ayuda="Email o celular: al menos uno."
        />
        <Campo
          etiqueta="Celular"
          value={telefono}
          onChange={(e) => setTelefono(e.target.value)}
          error={errores.telefono}
          placeholder="+57…"
        />
        <Selector etiqueta="Rol" value={rol} onChange={(e) => setRol(e.target.value as Rol)} error={errores.rol}>
          <option value="">Elige un rol</option>
          {asignables.map((r) => (
            <option key={r.rol} value={r.rol}>
              {etiquetaRol[r.rol]} — {r.descripcion}
            </option>
          ))}
        </Selector>
        {pideDistribuidora && (
          <Selector
            etiqueta="Distribuidora"
            value={proveedorId}
            onChange={(e) => setProveedorId(e.target.value)}
            error={errores.proveedor_id}
          >
            <option value="">Elige una distribuidora</option>
            {(proveedores.data?.items ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </Selector>
        )}
        {pidePermisos && (
          <CamposPermisos
            perfilId={perfilId}
            onPerfil={setPerfilId}
            sucursalIds={sucursalIds}
            onSucursales={setSucursalIds}
          />
        )}
        <div className="rounded-md bg-zinc-50 px-3 py-2 text-sm text-zinc-700">
          Contraseña temporal: <strong className="font-mono tracking-wide">{password}</strong>
          <p className="mt-1 text-xs text-zinc-500">Díctala por teléfono. Al entrar tendrá que cambiarla.</p>
        </div>
      </Tarjeta>
    </form>
  )
}
