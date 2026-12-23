import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@/lib/api/schema'
import { api } from '@/lib/api/client'
import { ErrorApi, llamar } from '@/lib/api/errores'
import { useSucursalActual } from '@/features/sucursales/contexto'

export type EstadoPedido = components['schemas']['EstadoPedido']
export type FilaBandeja = components['schemas']['FilaBandeja']
export type SubpedidoPanel = components['schemas']['SubpedidoPanel']

export const POR_PAGINA = 50

export function useBandeja(
  f: { estado?: EstadoPedido; q?: string; pagina?: number; forma_pago?: string; desde?: string; hasta?: string; orden?: string },
  o: { habilitado?: boolean } = {}) {
  // La sucursal elegida en el selector del panel filtra la bandeja.
  const { parametro: sucursal } = useSucursalActual()
  return useQuery({
    queryKey: ['pedidos', f, sucursal],
    queryFn: () =>
      llamar(
        api.GET('/pedidos', {
          params: {
            query: {
              estado: f.estado,
              q: f.q || undefined,
              pagina: f.pagina,
              por_pagina: POR_PAGINA,
              sucursal,
              forma_pago: (f.forma_pago || undefined) as 'contado' | 'credito' | 'sin' | undefined,
              desde: f.desde || undefined,
              hasta: f.hasta || undefined,
              orden: (f.orden || undefined) as 'recientes' | 'antiguos' | 'cliente' | 'mayor_valor' | 'menor_valor' | undefined,
            },
          },
        }),
      ),
    placeholderData: keepPreviousData,
    enabled: o.habilitado ?? true,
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

// Marcar entregado con la prueba de entrega (fase 10): foto (multipart) y nota;
// de contado, también el cobro. Sin foto, confirma la que reportó el transportista.
export function useEntregar(id: number) {
  const alGuardar = useAlGuardar()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (v: { foto?: File | null; nota?: string; pagos?: components['schemas']['PagoCaja'][] }) => {
      if (!v.foto) {
        return llamar(api.POST('/pedidos/{id}/entrega', { params: { path: { id } }, body: { nota: v.nota, pagos: v.pagos } }))
      }
      const body = new FormData()
      body.append('datos', JSON.stringify({ nota: v.nota ?? '', pagos: v.pagos ?? [] }))
      body.append('foto', v.foto)
      let res: Response
      try {
        res = await fetch(`/api/pedidos/${id}/entrega`, { method: 'POST', body, credentials: 'include' })
      } catch {
        throw new ErrorApi(0, 'sin_conexion', 'No hay conexión con el servidor. Revisa tu internet.')
      }
      const cuerpo = await res.json().catch(() => null)
      if (!res.ok) {
        throw new ErrorApi(
          res.status,
          cuerpo?.error?.code ?? 'error_desconocido',
          cuerpo?.error?.message ?? 'Ocurrió un error. Intenta de nuevo.',
          cuerpo?.error?.campo,
        )
      }
      return cuerpo as SubpedidoPanel
    },
    onSuccess: (p) => {
      alGuardar(p)
      for (const k of ['caja', 'caja-movimientos', 'guia', 'despachos', 'cartera']) void queryClient.invalidateQueries({ queryKey: [k] })
    },
  })
}

export function useRechazarEntrega(id: number) {
  const alGuardar = useAlGuardar()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (motivo: string) =>
      llamar(api.POST('/pedidos/{id}/entrega/rechazar', { params: { path: { id } }, body: { motivo } })),
    onSuccess: (p) => {
      alGuardar(p)
      void queryClient.invalidateQueries({ queryKey: ['despachos'] })
    },
  })
}

// La foto se sirve por la API con sesión (nunca como archivo público).
export function urlFotoEntrega(id: number) {
  return `/api/pedidos/${id}/entrega/foto`
}
