import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@/lib/api/schema'
import { api } from '@/lib/api/client'
import { llamar } from '@/lib/api/errores'
import type { UsuarioAdmin } from '@/features/usuarios/api'

export type Perfil = components['schemas']['Perfil']
export type DatosPerfil = components['schemas']['DatosPerfil']
export type Modulo = components['schemas']['Modulo']

// Perfiles de permisos del equipo de la cuenta (solo el dueño).
export function usePerfiles(habilitado = true) {
  return useQuery({
    queryKey: ['perfiles'],
    queryFn: () => llamar(api.GET('/perfiles')),
    enabled: habilitado,
  })
}

export function usePerfil(id: number | undefined) {
  return useQuery({
    queryKey: ['perfil', id],
    queryFn: () => llamar(api.GET('/perfiles/{id}', { params: { path: { id: id! } } })),
    enabled: id !== undefined,
  })
}

// Módulos que se pueden asignar (con su permiso de ver y de gestionar).
export function useModulos() {
  return useQuery({
    queryKey: ['perfiles', 'modulos'],
    queryFn: () => llamar(api.GET('/perfiles/modulos')),
    staleTime: Infinity,
  })
}

function useAlGuardar() {
  const queryClient = useQueryClient()
  return (p: Perfil) => {
    queryClient.setQueryData(['perfil', p.id], p)
    void queryClient.invalidateQueries({ queryKey: ['perfiles'] })
    // Los usuarios muestran el nombre del perfil.
    void queryClient.invalidateQueries({ queryKey: ['usuarios'] })
  }
}

export function useCrearPerfil() {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (body: DatosPerfil) => llamar(api.POST('/perfiles', { body })),
    onSuccess: alGuardar,
  })
}

export function useEditarPerfil(id: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (body: DatosPerfil) => llamar(api.PUT('/perfiles/{id}', { params: { path: { id } }, body })),
    onSuccess: alGuardar,
  })
}

// Perfil (null = permisos fijos del rol) y sucursales (vacío = todas) de un miembro del equipo.
export function useAsignarPermisos() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, perfil_id, sucursal_ids }: { id: number; perfil_id: number | null; sucursal_ids: number[] }) =>
      llamar(api.PUT('/usuarios/{id}/permisos', { params: { path: { id } }, body: { perfil_id, sucursal_ids } })),
    onSuccess: (u: UsuarioAdmin) => {
      queryClient.setQueryData(['usuario', u.id], u)
      void queryClient.invalidateQueries({ queryKey: ['usuarios'] })
      void queryClient.invalidateQueries({ queryKey: ['perfiles'] })
    },
  })
}

// Nivel de un módulo en un perfil, para la tabla de "Sin acceso / Ver / Gestionar".
export type Nivel = 'ninguno' | 'ver' | 'gestionar'

export function nivelDe(m: Modulo, permisos: string[]): Nivel {
  if (permisos.includes(m.gestionar)) return 'gestionar'
  if (permisos.includes(m.ver)) return 'ver'
  return 'ninguno'
}

export function permisosDe(modulos: Modulo[], niveles: Record<string, Nivel>): string[] {
  const res: string[] = []
  for (const m of modulos) {
    const n = niveles[m.clave] ?? 'ninguno'
    if (n === 'ver' || n === 'gestionar') res.push(m.ver)
    if (n === 'gestionar') res.push(m.gestionar)
  }
  return res
}

// "Pedidos (gestionar) · Stock (ver)" para listas.
export function resumenPermisos(modulos: Modulo[], permisos: string[]): string {
  const partes = modulos
    .map((m) => ({ m, n: nivelDe(m, permisos) }))
    .filter((x) => x.n !== 'ninguno')
    .map((x) => `${x.m.nombre} (${x.n === 'gestionar' ? 'gestionar' : 'ver'})`)
  return partes.length ? partes.join(' · ') : 'Sin acceso a módulos'
}
