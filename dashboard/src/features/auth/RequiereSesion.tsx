import { Navigate, Outlet, useLocation } from 'react-router'
import { Boton } from '@/components/ui/Boton'
import { PantallaCentrada } from '@/components/PantallaCentrada'
import { UsuarioContexto } from '@/features/auth/contexto'
import { useLogout, useSesion } from '@/features/auth/sesion'

// Protege las rutas del dashboard. Es solo experiencia de usuario: quien
// realmente decide el acceso es la API en cada petición.
export function RequiereSesion() {
  const sesion = useSesion()
  const location = useLocation()

  if (sesion.isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-zinc-500" role="status">
        Cargando…
      </div>
    )
  }
  if (sesion.isError) {
    return (
      <PantallaCentrada titulo="No pudimos conectarnos" subtitulo={sesion.error.message}>
        <Boton onClick={() => sesion.refetch()} className="w-full">
          Reintentar
        </Boton>
      </PantallaCentrada>
    )
  }
  if (!sesion.data) {
    return <Navigate to="/login" replace state={{ desde: location.pathname + location.search }} />
  }
  // Una cuenta de ferretería compra en la tienda y no entra al dashboard (la API
  // ya le niega todo). Pasa si las dos apps comparten cookies, como en local.
  if (sesion.data.rol === 'cliente') {
    return <CuentaDeTienda />
  }
  if (sesion.data.debe_cambiar_password) {
    return <Navigate to="/cambiar-password" replace />
  }
  return (
    <UsuarioContexto.Provider value={sesion.data}>
      <Outlet />
    </UsuarioContexto.Provider>
  )
}

function CuentaDeTienda() {
  const logout = useLogout()
  return (
    <PantallaCentrada
      titulo="Esta cuenta es de una ferretería"
      subtitulo="Las ferreterías compran en la tienda. El dashboard es para las distribuidoras y su equipo."
    >
      <Boton onClick={() => logout.mutate()} cargando={logout.isPending} className="w-full">
        Ingresar con otra cuenta
      </Boton>
    </PantallaCentrada>
  )
}
