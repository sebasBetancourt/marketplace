import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@/lib/api/schema'
import { api } from '@/lib/api/client'
import { llamar } from '@/lib/api/errores'

export type ProveedorFila = components['schemas']['ProveedorFila']
export type ProveedorDetalle = components['schemas']['ProveedorDetalle']
export type DatosProveedor = components['schemas']['DatosProveedor']
export type EstadoProveedor = components['schemas']['EstadoProveedor']
export type VisibilidadPrecios = components['schemas']['VisibilidadPrecios']

export const POR_PAGINA = 50

export function useProveedores(f: { q?: string; estado?: EstadoProveedor; pagina?: number }) {
  return useQuery({
    queryKey: ['proveedores', f],
    queryFn: () =>
      llamar(
        api.GET('/proveedores', {
          params: { query: { q: f.q || undefined, estado: f.estado, pagina: f.pagina, por_pagina: POR_PAGINA } },
        }),
      ),
    placeholderData: keepPreviousData,
  })
}

export function useProveedor(id: number) {
  return useQuery({
    queryKey: ['proveedor', id],
    queryFn: () => llamar(api.GET('/proveedores/{id}', { params: { path: { id } } })),
  })
}

export function useMiDistribuidora(habilitado = true) {
  return useQuery({
    queryKey: ['proveedor', 'mia'],
    queryFn: () => llamar(api.GET('/proveedores/mia')),
    enabled: habilitado,
  })
}

function useAlGuardar() {
  const queryClient = useQueryClient()
  return (p: ProveedorDetalle) => {
    queryClient.setQueryData(['proveedor', p.id], p)
    void queryClient.invalidateQueries({ queryKey: ['proveedores'] })
    void queryClient.invalidateQueries({ queryKey: ['proveedor', 'mia'] })
  }
}

export function useEditarProveedor(id: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (body: DatosProveedor) => llamar(api.PUT('/proveedores/{id}', { params: { path: { id } }, body })),
    onSuccess: alGuardar,
  })
}

export function useEditarMiDistribuidora() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: DatosProveedor) => llamar(api.PUT('/proveedores/mia', { body })),
    onSuccess: (p) => queryClient.setQueryData(['proveedor', 'mia'], p),
  })
}

export function useSuspenderProveedor(id: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (motivo: string) => llamar(api.POST('/proveedores/{id}/suspender', { params: { path: { id } }, body: { motivo } })),
    onSuccess: alGuardar,
  })
}

export function useReactivarProveedor(id: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: () => llamar(api.POST('/proveedores/{id}/reactivar', { params: { path: { id } } })),
    onSuccess: alGuardar,
  })
}
