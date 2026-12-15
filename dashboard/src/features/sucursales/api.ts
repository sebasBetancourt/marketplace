import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@/lib/api/schema'
import { api } from '@/lib/api/client'
import { llamar } from '@/lib/api/errores'

export type Sucursal = components['schemas']['Sucursal']
export type DatosSucursal = components['schemas']['DatosSucursal']

// Las sucursales que el usuario puede ver. Solo para usuarios de una cuenta:
// el superadmin no tiene selector.
export function useSucursales(habilitado = true) {
  return useQuery({
    queryKey: ['sucursales'],
    queryFn: () => llamar(api.GET('/sucursales')),
    enabled: habilitado,
    staleTime: 5 * 60_000,
  })
}

export function useSucursal(id: number | undefined) {
  return useQuery({
    queryKey: ['sucursal', id],
    queryFn: () => llamar(api.GET('/sucursales/{id}', { params: { path: { id: id! } } })),
    enabled: id !== undefined,
  })
}

function useAlGuardar() {
  const queryClient = useQueryClient()
  return (s: Sucursal) => {
    queryClient.setQueryData(['sucursal', s.id], s)
    void queryClient.invalidateQueries({ queryKey: ['sucursales'] })
    // La principal comparte datos con "Mi distribuidora".
    if (s.es_principal) void queryClient.invalidateQueries({ queryKey: ['proveedor', 'mia'] })
  }
}

export function useCrearSucursal() {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (body: DatosSucursal) => llamar(api.POST('/sucursales', { body })),
    onSuccess: alGuardar,
  })
}

export function useEditarSucursal(id: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (body: DatosSucursal) => llamar(api.PUT('/sucursales/{id}', { params: { path: { id } }, body })),
    onSuccess: alGuardar,
  })
}

export function useCambiarActivaSucursal(id: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (activa: boolean) =>
      llamar(
        activa
          ? api.POST('/sucursales/{id}/activar', { params: { path: { id } } })
          : api.POST('/sucursales/{id}/desactivar', { params: { path: { id } } }),
      ),
    onSuccess: alGuardar,
  })
}
