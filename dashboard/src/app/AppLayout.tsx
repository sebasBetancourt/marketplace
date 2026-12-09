import { NavLink, Outlet } from 'react-router'
import { navegacion } from '@/app/navegacion'

// TODO(auth): filtrar `navegacion` por el rol de la sesión y redirigir a /login
// si no hay sesión. Mientras no exista auth se muestran todas las secciones.
export function AppLayout() {
  return (
    <div className="flex min-h-screen">
      <aside className="w-56 shrink-0 border-r border-zinc-200 bg-white p-4">
        <p className="mb-6 px-2 text-sm font-semibold text-marca">Marketplace · Dashboard</p>
        <nav className="flex flex-col gap-1">
          {navegacion.map((item) => (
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
      </aside>
      <main className="flex-1 p-8">
        <Outlet />
      </main>
    </div>
  )
}
