import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@/lib/api/schema'
import { api } from '@/lib/api/client'
import { llamar } from '@/lib/api/errores'

export type UsuarioAdmin = components['schemas']['UsuarioAdmin']
export type CrearUsuario = components['schemas']['CrearUsuarioRequest']
export type EditarUsuario = components['schemas']['EditarUsuarioRequest']
export type CambiarRol = components['schemas']['CambiarRolRequest']

export const POR_PAGINA = 50

export type FiltroUsuarios = {
  q?: string
  activo?: boolean
  rol?: components['schemas']['Rol']
  pagina?: number
}

export function useUsuarios(f: FiltroUsuarios) {
  return useQuery({
    queryKey: ['usuarios', f],
    queryFn: () =>
      llamar(
        api.GET('/usuarios', {
          params: {
            query: {
              q: f.q || undefined,
              activo: f.activo,
              rol: f.rol,
              pagina: f.pagina,
              por_pagina: POR_PAGINA,
            },
          },
        }),
      ),
    placeholderData: keepPreviousData,
  })
}

export function useUsuarioAdmin(id: number | undefined) {
  return useQuery({
    queryKey: ['usuario', id],
    queryFn: () => llamar(api.GET('/usuarios/{id}', { params: { path: { id: id! } } })),
    enabled: id !== undefined,
  })
}

export function useRoles() {
  return useQuery({
    queryKey: ['roles'],
    queryFn: () => llamar(api.GET('/roles')),
  })
}

function useAlGuardar() {
  const queryClient = useQueryClient()
  return (u?: UsuarioAdmin) => {
    if (u) queryClient.setQueryData(['usuario', u.id], u)
    void queryClient.invalidateQueries({ queryKey: ['usuarios'] })
    void queryClient.invalidateQueries({ queryKey: ['usuario'] })
  }
}

export function useCrearUsuario() {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (body: CrearUsuario) => llamar(api.POST('/usuarios', { body })),
    onSuccess: alGuardar,
  })
}

export function useEditarUsuario(id: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (body: EditarUsuario) => llamar(api.PATCH('/usuarios/{id}', { params: { path: { id } }, body })),
    onSuccess: alGuardar,
  })
}

export function useCambiarRol(id: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (body: CambiarRol) => llamar(api.PUT('/usuarios/{id}/rol', { params: { path: { id } }, body })),
    onSuccess: alGuardar,
  })
}

export function useActivarUsuario(id: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: () => llamar(api.POST('/usuarios/{id}/activar', { params: { path: { id } } })),
    onSuccess: alGuardar,
  })
}

export function useDesactivarUsuario(id: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: () => llamar(api.POST('/usuarios/{id}/desactivar', { params: { path: { id } } })),
    onSuccess: alGuardar,
  })
}

export function useResetearPassword(id: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (password_temporal: string) =>
      llamar(api.POST('/usuarios/{id}/password', { params: { path: { id } }, body: { password_temporal } })),
    onSuccess: () => alGuardar(),
  })
}

export function useCerrarSesiones(id: number) {
  return useMutation({
    mutationFn: () => llamar(api.POST('/usuarios/{id}/sesiones/revocar', { params: { path: { id } } })),
  })
}

export function useQuitar2FA(id: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: () => llamar(api.POST('/usuarios/{id}/2fa/desactivar', { params: { path: { id } } })),
    onSuccess: () => alGuardar(),
  })
}
