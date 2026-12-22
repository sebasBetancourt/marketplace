import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@/lib/api/schema'
import { api } from '@/lib/api/client'
import { llamar } from '@/lib/api/errores'
import { useSucursalActual } from '@/features/sucursales/contexto'

export type EstadoPedido = components['schemas']['EstadoPedido']
export type FilaBandeja = components['schemas']['FilaBandeja']
export type SubpedidoPanel = components['schemas']['SubpedidoPanel']

export const POR_PAGINA = 50

export function useBandeja(f: { estado?: EstadoPedido; q?: string; pagina?: number }) {
  // La sucursal elegida en el selector del panel filtra la bandeja.
  const { parametro: sucursal } = useSucursalActual()
  return useQuery({
    queryKey: ['pedidos', f, sucursal],
    queryFn: () =>
      llamar(
        api.GET('/pedidos', {
          params: {
            query: { estado: f.estado, q: f.q || undefined, pagina: f.pagina, por_pagina: POR_PAGINA, sucursal },
          },
        }),
      ),
    placeholderData: keepPreviousData,
    // Los pedidos llegan solos: la bandeja se refresca cada minuto mientras está abierta.
    refetchInterval: 60_000,
  })
}

export function useSubpedido(id: number) {
  return useQuery({
    queryKey: ['pedido', id],
    queryFn: () => llamar(api.GET('/pedidos/{id}', { params: { path: { id } } })),
  })
}

function useAlGuardar() {
  const queryClient = useQueryClient()
  return (p: SubpedidoPanel) => {
    queryClient.setQueryData(['pedido', p.id], p)
    void queryClient.invalidateQueries({ queryKey: ['pedidos'] })
  }
}

export function useCambiarEstado(id: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    // Al confirmar: forma de pago y plazo (sin ellos, la condición del cliente).
    // Al entregar uno de contado: cómo lo pagaron (entra a la caja).
    mutationFn: (body: {
      estado: EstadoPedido
      motivo?: string
      forma_pago?: 'contado' | 'credito'
      plazo_dias?: number | null
      pagos?: components['schemas']['PagoCaja'][]
    }) =>
      llamar(api.POST('/pedidos/{id}/estado', { params: { path: { id } }, body })),
    onSuccess: alGuardar,
  })
}

export function useEditarPrecios(id: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (items: { detalle_id: number; precio_acordado: number | null }[]) =>
      llamar(api.PUT('/pedidos/{id}/precios', { params: { path: { id } }, body: { items } })),
    onSuccess: alGuardar,
  })
}
