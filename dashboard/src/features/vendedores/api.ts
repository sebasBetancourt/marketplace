import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@/lib/api/schema'
import { api } from '@/lib/api/client'
import { llamar } from '@/lib/api/errores'

export type Vendedor = components['schemas']['Vendedor']
export type DatosVendedor = components['schemas']['DatosVendedor']

export function useVendedores(habilitado = true) {
  return useQuery({ queryKey: ['vendedores'], queryFn: () => llamar(api.GET('/vendedores')), enabled: habilitado })
}

export function useGuardarVendedor(id?: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: DatosVendedor) =>
      id ? llamar(api.PUT('/vendedores/{id}', { params: { path: { id } }, body })) : llamar(api.POST('/vendedores', { body })),
    onSuccess: (r) => queryClient.setQueryData(['vendedores'], r),
  })
}

// El vendedor de un cliente en una sucursal (null = quitarlo).
export function useAsignarVendedor(cliente: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: { sucursal_id: number; vendedor_id: number | null }) =>
      llamar(api.PUT('/vendedores/clientes/{id}', { params: { path: { id: cliente } }, body })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['cliente', cliente] })
      void queryClient.invalidateQueries({ queryKey: ['vendedores'] })
    },
  })
}

export function useCambiarVendedorPedido(subpedido: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (vendedor_id: number | null) =>
      llamar(api.PUT('/vendedores/subpedidos/{id}', { params: { path: { id: subpedido } }, body: { vendedor_id } })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['pedido', subpedido] }),
  })
}
