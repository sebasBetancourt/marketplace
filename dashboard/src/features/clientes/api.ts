import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@/lib/api/schema'
import { api } from '@/lib/api/client'
import { llamar } from '@/lib/api/errores'
import { useSucursalActual } from '@/features/sucursales/contexto'

export type ClienteFila = components['schemas']['ClienteFila']
export type ClienteDetalle = components['schemas']['ClienteDetalle']
export type DatosCliente = components['schemas']['DatosCliente']
export type OrigenCliente = components['schemas']['OrigenCliente']
export type NuevoCliente = DatosCliente & {
  autorizado: boolean
  // Sucursal en cuyo "Mis clientes" queda. Sin ella, la principal.
  sucursal_id?: number
  cuenta?: { nombre: string; email?: string; celular?: string; password_temporal: string }
}

export const POR_PAGINA = 50

export function useClientes(f: { q?: string; origen?: OrigenCliente; pagina?: number }) {
  const { parametro: sucursal } = useSucursalActual()
  return useQuery({
    queryKey: ['clientes', f, sucursal],
    queryFn: () =>
      llamar(
        api.GET('/clientes', {
          params: {
            query: { q: f.q || undefined, origen: f.origen, pagina: f.pagina, por_pagina: POR_PAGINA, sucursal },
          },
        }),
      ),
    placeholderData: keepPreviousData,
  })
}

export function useCliente(id: number) {
  return useQuery({
    queryKey: ['cliente', id],
    queryFn: () => llamar(api.GET('/clientes/{id}', { params: { path: { id } } })),
  })
}

export function useCrearCliente() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: NuevoCliente) => llamar(api.POST('/clientes', { body })),
    onSuccess: (r) => {
      queryClient.setQueryData(['cliente', r.cliente.id], r.cliente)
      void queryClient.invalidateQueries({ queryKey: ['clientes'] })
    },
  })
}

export function useEditarCliente(id: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: DatosCliente) => llamar(api.PUT('/clientes/{id}', { params: { path: { id } }, body })),
    onSuccess: (c) => {
      queryClient.setQueryData(['cliente', id], c)
      void queryClient.invalidateQueries({ queryKey: ['clientes'] })
    },
  })
}
