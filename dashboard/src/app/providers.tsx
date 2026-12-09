import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from 'react-router/dom'
import { router } from '@/app/router'
import { claveAvisoLogin, claveSesion } from '@/features/auth/sesion'
import { esErrorApi } from '@/lib/api/errores'

// Si cualquier petición descubre que la sesión se acabó (venció, la cerraron
// desde otro lado o un administrador la revocó), se marca la sesión como
// vacía y RequiereSesion manda al login. Si la API dice que hay que cambiar la
// contraseña, se vuelve a pedir /auth/me para que el guard lo vea.
function alFallar(error: unknown) {
  if (!esErrorApi(error)) return
  if (error.status === 401 && (error.codigo === 'no_autenticado' || error.codigo === 'sesion_invalida')) {
    // Solo avisa si había sesión: al abrir el dashboard sin sesión no es una sorpresa.
    if (queryClient.getQueryData(claveSesion)) {
      queryClient.setQueryData(claveAvisoLogin, 'Tu sesión terminó. Ingresa de nuevo para continuar.')
    }
    queryClient.setQueryData(claveSesion, null)
  }
  if (error.status === 403 && error.codigo === 'debe_cambiar_password') {
    void queryClient.invalidateQueries({ queryKey: claveSesion })
  }
}

const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: alFallar }),
  mutationCache: new MutationCache({ onError: alFallar }),
  defaultOptions: {
    queries: {
      // Un dashboard operativo necesita datos frescos al volver a la pestaña,
      // pero no refetch en cada render.
      staleTime: 30_000,
      // Reintentar no arregla un 4xx (sin sesión, sin permiso, datos inválidos).
      retry: (fallos, error) => !(esErrorApi(error) && error.status >= 400 && error.status < 500) && fallos < 1,
    },
  },
})

export function Providers() {
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
}
