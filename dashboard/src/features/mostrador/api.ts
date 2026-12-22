import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import type { components } from '@/lib/api/schema'
import { api } from '@/lib/api/client'
import { llamar } from '@/lib/api/errores'
import { useAlGuardarCaja, useSucursalCaja } from '@/features/caja/api'

export type ProductoMostrador = components['schemas']['ProductoMostrador']
export type VentaMostrador = components['schemas']['VentaMostrador']
export type PagoCaja = components['schemas']['PagoCaja']

export function useBuscarMostrador(q: string) {
  const { id } = useSucursalCaja()
  const texto = q.trim()
  return useQuery({
    queryKey: ['mostrador-productos', texto.toLowerCase(), id],
    queryFn: () => llamar(api.GET('/mostrador/productos', { params: { query: { q: texto, sucursal: id } } })),
    enabled: texto.length >= 1 && id !== undefined,
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  })
}

export type NuevaVenta = {
  cliente_id: number | null
  lineas: { producto_id: number; cantidad: number; precio: number | null }[]
  pagos: PagoCaja[]
  efectivo_recibido: number | null
  notas?: string
}

export function useVender() {
  const { id } = useSucursalCaja()
  const alGuardar = useAlGuardarCaja()
  return useMutation({
    mutationFn: (body: NuevaVenta) => llamar(api.POST('/mostrador/ventas', { body: { ...body, sucursal_id: id ?? null } })),
    onSuccess: alGuardar,
  })
}

export function useVentasMostrador(f: { q?: string; turno?: number; pagina?: number }) {
  const { id } = useSucursalCaja()
  return useQuery({
    queryKey: ['ventas-mostrador', f, id],
    queryFn: () => llamar(api.GET('/mostrador/ventas', { params: { query: { ...f, q: f.q || undefined, sucursal: id } } })),
    enabled: id !== undefined,
    placeholderData: keepPreviousData,
  })
}

export function useVentaMostrador(id: number) {
  return useQuery({
    queryKey: ['venta-mostrador', id],
    queryFn: () => llamar(api.GET('/mostrador/ventas/{id}', { params: { path: { id } } })),
  })
}

export function useAnularVenta(id: number) {
  const alGuardar = useAlGuardarCaja()
  return useMutation({
    mutationFn: (motivo: string) => llamar(api.POST('/mostrador/ventas/{id}/anular', { params: { path: { id } }, body: { motivo } })),
    onSuccess: alGuardar,
  })
}

export function useDevolver(id: number) {
  const alGuardar = useAlGuardarCaja()
  return useMutation({
    mutationFn: (body: {
      lineas: { detalle_id: number; cantidad: number }[]
      motivo: string
      medio: 'efectivo' | 'transferencia'
      cuenta_bancaria_id: number | null
    }) => llamar(api.POST('/mostrador/ventas/{id}/devoluciones', { params: { path: { id } }, body })),
    onSuccess: alGuardar,
  })
}
