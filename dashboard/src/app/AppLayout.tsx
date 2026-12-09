import { Link, NavLink, Outlet, useNavigate } from 'react-router'
import { navegacion } from '@/app/navegacion'
import { Boton } from '@/components/ui/Boton'
import { etiquetaRol, type Rol } from '@/features/auth/roles'
import { useUsuario } from '@/features/auth/contexto'
import { useLogout } from '@/features/auth/sesion'

export function AppLayout() {
  const usuario = useUsuario()
  const logout = useLogout()
  const navigate = useNavigate()

  // El menú muestra solo lo que el rol puede usar. Es UX: la API valida igual.
  const items = navegacion.filter((item) => item.roles.includes(usuario.rol as Rol))

  return (
    <div className="flex min-h-screen">
      <aside className="flex w-56 shrink-0 flex-col border-r border-zinc-200 bg-white p-4">
        <p className="mb-6 px-2 text-sm font-semibold text-marca">Marketplace · Dashboard</p>
        <nav className="flex flex-col gap-1" aria-label="Principal">
          {items.map((item) => (
            <NavLink
              key={item.ruta}
              to={item.ruta}
              end={item.ruta === '/'}
              className={({ isActive }) =>
                `rounded-md px-2 py-1.5 text-sm ${
                  isActive ? 'bg-marca text-marca-contraste' : 'text-zinc-700 hover:bg-zinc-100'
                }`
              }
            >
              {item.etiqueta}
            </NavLink>
          ))}
        </nav>

        <div className="mt-auto border-t border-zinc-200 pt-4">
          <p className="truncate px-2 text-sm font-medium">{usuario.nombre}</p>
          <p className="px-2 text-xs text-zinc-500">{etiquetaRol[usuario.rol]}</p>
          <div className="mt-3 flex flex-col items-start gap-1 px-2">
            <Link to="/cambiar-password" className="text-xs text-zinc-600 hover:underline">
              Cambiar contraseña
            </Link>
            <Boton
              variante="texto"
              className="!px-0 !py-0 text-xs"
              cargando={logout.isPending}
              onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/login', { replace: true }) })}
            >
              Cerrar sesión
            </Boton>
          </div>
        </div>
      </aside>
      <main className="flex-1 p-8">
        <Outlet />
      </main>
    </div>
  )
}
