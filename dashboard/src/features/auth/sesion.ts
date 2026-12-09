import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Usuario } from '@/features/auth/roles'
import { api } from '@/lib/api/client'
import { esErrorApi, llamar } from '@/lib/api/errores'

export const claveSesion = ['sesion'] as const

// Mensaje para el login cuando la sesión se acabó sin que la persona la cerrara
// (venció por inactividad, la cerró un administrador, cambió la contraseña en
// otro dispositivo). Vive en el caché de Query para no depender del router.
export const claveAvisoLogin = ['aviso-login'] as const

// useSesion devuelve el usuario de la sesión, o null si no hay sesión.
// La cookie es HttpOnly: el navegador no la puede leer, así que la única forma
// de saber si hay sesión es preguntarle a la API.
export function useSesion() {
  return useQuery({
    queryKey: claveSesion,
    queryFn: async (): Promise<Usuario | null> => {
      try {
        return await llamar(api.GET('/auth/me'))
      } catch (e) {
        if (esErrorApi(e, 401)) return null
        throw e
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  })
}

export function useLogin() {
  return useMutation({
    mutationFn: (datos: { identificador: string; password: string }) =>
      llamar(api.POST('/auth/login', { body: { ...datos, canal: 'dashboard' } })),
  })
}

export function useVerificar2FA() {
  return useMutation({
    mutationFn: (codigo: string) => llamar(api.POST('/auth/2fa', { body: { codigo } })),
  })
}

export function useLogout() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => llamar(api.POST('/auth/logout')),
    // Pase lo que pase en la API, en este navegador la sesión se acaba: se
    // borra todo lo cacheado para que el siguiente usuario no vea datos ajenos.
    // La sesión se deja en null (no se borra) para que nadie vuelva a pedir
    // /auth/me mientras se redirige al login.
    onSettled: () => {
      queryClient.setQueryData(claveSesion, null)
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== claveSesion[0] })
    },
  })
}

export function useCambiarPassword() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: { password_actual: string; password_nueva: string; codigo?: string }) =>
      llamar(api.POST('/auth/password', { body })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: claveSesion }),
  })
}

// El secreto del 2FA solo se muestra una vez: gcTime 0 lo saca de la memoria
// de TanStack Query apenas la pantalla deja de usarlo.
export function useConfigurar2FA() {
  return useMutation({
    mutationFn: () => llamar(api.POST('/auth/2fa/configurar')),
    gcTime: 0,
  })
}

// Activar el 2FA cierra las demás sesiones del usuario (se abrieron sin él).
export function useActivar2FA() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (codigo: string) => llamar(api.POST('/auth/2fa/activar', { body: { codigo } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: claveSesion }),
  })
}

export function useDesactivar2FA() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: { password: string; codigo: string }) => llamar(api.POST('/auth/2fa/desactivar', { body })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: claveSesion }),
  })
}
