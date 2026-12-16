import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@/lib/api/schema'
import { api } from '@/lib/api/client'
import { ErrorApi, llamar } from '@/lib/api/errores'
import { useSucursalActual } from '@/features/sucursales/contexto'

export type FilaInventario = components['schemas']['FilaInventario']
export type ResumenInventario = components['schemas']['ResumenInventario']
export type EstadoInventario = components['schemas']['EstadoInventario']
export type MovimientoStock = components['schemas']['MovimientoStock']
export type TipoMovimiento = components['schemas']['TipoMovimientoStock']
export type MotivoMovimiento = components['schemas']['MotivoMovimientoStock']
export type RegistrarMovimiento = components['schemas']['RegistrarMovimientoRequest']
export type VistaImportacion = components['schemas']['VistaImportacionStock']
export type PropuestaSalida = components['schemas']['PropuestaSalidaPedido']

export const POR_PAGINA = 50

export const etiquetaTipo: Record<TipoMovimiento, string> = {
  entrada: 'Entrada por compra',
  conteo: 'Conteo',
  perdida: 'Pérdida o daño',
  devolucion: 'Devolución de cliente',
  salida_pedido: 'Salida por pedido',
}

export const etiquetaMotivo: Record<MotivoMovimiento, string> = {
  ingreso: 'Entrada',
  ajuste: 'Conteo',
  perdida: 'Pérdida',
  devolucion: 'Devolución',
  salida_pedido: 'Pedido',
}

export type FiltroInventario = {
  q?: string
  estado?: EstadoInventario
  pagina?: number
}

export function useInventario(f: FiltroInventario, opciones: { habilitado?: boolean } = {}) {
  const { parametro: sucursal } = useSucursalActual()
  return useQuery({
    enabled: opciones.habilitado ?? true,
    queryKey: ['stock', f, sucursal],
    queryFn: () =>
      llamar(
        api.GET('/stock', {
          params: {
            query: { q: f.q || undefined, estado: f.estado, pagina: f.pagina, por_pagina: POR_PAGINA, sucursal },
          },
        }),
      ),
    placeholderData: keepPreviousData,
  })
}

export function useMovimientos(f: {
  producto_id?: number
  motivo?: MotivoMovimiento
  desde?: string
  hasta?: string
  pagina?: number
  por_pagina?: number
}) {
  const { parametro: sucursal } = useSucursalActual()
  return useQuery({
    queryKey: ['stock', 'movimientos', f, sucursal],
    queryFn: () =>
      llamar(
        api.GET('/stock/movimientos', {
          params: {
            query: {
              producto_id: f.producto_id,
              motivo: f.motivo,
              desde: f.desde,
              hasta: f.hasta,
              pagina: f.pagina,
              por_pagina: f.por_pagina ?? POR_PAGINA,
              sucursal,
            },
          },
        }),
      ),
    placeholderData: keepPreviousData,
  })
}

export function useMovimientosProducto(id: number | undefined, porPagina = 10) {
  return useQuery({
    queryKey: ['stock', 'producto', id, 'movimientos'],
    queryFn: () =>
      llamar(
        api.GET('/stock/productos/{id}/movimientos', {
          params: { path: { id: id! }, query: { por_pagina: porPagina } },
        }),
      ),
    enabled: id !== undefined,
  })
}

export function usePropuestaSalida(subpedidoId: number | undefined) {
  return useQuery({
    queryKey: ['stock', 'propuesta', subpedidoId],
    queryFn: () =>
      llamar(api.GET('/stock/pedidos/{subpedido}/propuesta', { params: { path: { subpedido: subpedidoId! } } })),
    enabled: subpedidoId !== undefined,
  })
}

function useInvalidarStock() {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({ queryKey: ['stock'] })
    void queryClient.invalidateQueries({ queryKey: ['productos'] })
    void queryClient.invalidateQueries({ queryKey: ['producto'] })
  }
}

export function useRegistrarMovimiento() {
  const alGuardar = useInvalidarStock()
  return useMutation({
    mutationFn: (body: RegistrarMovimiento) => llamar(api.POST('/stock/movimientos', { body })),
    onSuccess: alGuardar,
  })
}

export function useRegistrarLote() {
  const alGuardar = useInvalidarStock()
  return useMutation({
    mutationFn: (body: components['schemas']['LoteMovimientosRequest']) =>
      llamar(api.POST('/stock/movimientos/lote', { body })),
    onSuccess: alGuardar,
  })
}

export function useFijarMinimo() {
  const alGuardar = useInvalidarStock()
  return useMutation({
    mutationFn: ({ id, stock_minimo }: { id: number; stock_minimo: number }) =>
      llamar(api.PUT('/stock/productos/{id}/minimo', { params: { path: { id } }, body: { stock_minimo } })),
    onSuccess: alGuardar,
  })
}

async function llamarFetch<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T
  const cuerpo = await res.json().catch(() => null)
  if (!res.ok) {
    throw new ErrorApi(
      res.status,
      cuerpo?.error?.code ?? 'error_desconocido',
      cuerpo?.error?.message ?? 'Ocurrió un error. Intenta de nuevo.',
      cuerpo?.error?.campo,
    )
  }
  return cuerpo as T
}

export function useImportarStock() {
  const alGuardar = useInvalidarStock()
  return useMutation({
    mutationFn: async ({ csv, aplicar, sucursalId }: { csv: File; aplicar: boolean; sucursalId?: number }) => {
      const body = new FormData()
      body.append('csv', csv)
      if (sucursalId) body.append('sucursal_id', String(sucursalId))
      return llamarFetch<VistaImportacion>(
        await fetch(`/api/stock/importar?aplicar=${aplicar ? 'true' : 'false'}`, {
          method: 'POST',
          body,
          credentials: 'include',
        }),
      )
    },
    onSuccess: (_r, vars) => {
      if (vars.aplicar) alGuardar()
    },
  })
}
