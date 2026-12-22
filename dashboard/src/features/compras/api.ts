import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@/lib/api/schema'
import { api } from '@/lib/api/client'
import { llamar, llamarFetch } from '@/lib/api/errores'
import { useSucursalActual } from '@/features/sucursales/contexto'

export type Tercero = components['schemas']['Tercero']
export type DatosTercero = components['schemas']['DatosTercero']
export type Compra = components['schemas']['Compra']
export type FilaCompra = components['schemas']['FilaCompra']
export type NuevaCompra = components['schemas']['NuevaCompra']
export type CompraPrevia = components['schemas']['CompraPrevia']
export type SoporteCompra = components['schemas']['SoporteCompra']
export type Retencion = components['schemas']['Retencion']

// Registrar o anular una compra mueve el inventario, la caja y la facturación.
function useAlGuardar() {
  const queryClient = useQueryClient()
  return () => {
    for (const k of ['compras', 'compra', 'documentos', 'documento', 'caja', 'stock', 'productos', 'egresos']) {
      void queryClient.invalidateQueries({ queryKey: [k] })
    }
  }
}

// ---------------------------------------------------------------------------
// Terceros
// ---------------------------------------------------------------------------

export function useTerceros(f: { q?: string; todos?: boolean; pagina?: number }, habilitado = true) {
  return useQuery({
    queryKey: ['terceros', f],
    queryFn: () =>
      llamar(api.GET('/terceros', { params: { query: { q: f.q || undefined, todos: f.todos ? '1' : undefined, pagina: f.pagina } } })),
    placeholderData: keepPreviousData,
    enabled: habilitado,
  })
}

export function useTercero(id?: number) {
  return useQuery({
    queryKey: ['tercero', id],
    queryFn: () => llamar(api.GET('/terceros/{id}', { params: { path: { id: id ?? 0 } } })),
    enabled: !!id,
  })
}

export function useGuardarTercero(id?: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: DatosTercero) =>
      id ? llamar(api.PUT('/terceros/{id}', { params: { path: { id } }, body })) : llamar(api.POST('/terceros', { body })),
    onSuccess: (t) => {
      queryClient.setQueryData(['tercero', t.id], t)
      void queryClient.invalidateQueries({ queryKey: ['terceros'] })
    },
  })
}

// ---------------------------------------------------------------------------
// Compras
// ---------------------------------------------------------------------------

export function useCompras(f: { soporte?: SoporteCompra; q?: string; desde?: string; hasta?: string; pagina?: number }) {
  const { parametro: sucursal } = useSucursalActual()
  return useQuery({
    queryKey: ['compras', f, sucursal],
    queryFn: () => llamar(api.GET('/compras', { params: { query: { ...f, q: f.q || undefined, sucursal } } })),
    placeholderData: keepPreviousData,
  })
}

export function useCompra(id: number) {
  return useQuery({
    queryKey: ['compra', id],
    queryFn: () => llamar(api.GET('/compras/{id}', { params: { path: { id } } })),
    // Mientras el documento soporte está "enviando", se vuelve a consultar.
    refetchInterval: (q) => (q.state.data?.documento_estado === 'enviando' ? 15_000 : false),
  })
}

export function useVistaPreviaCompra() {
  return useMutation({ mutationFn: (body: NuevaCompra) => llamar(api.POST('/compras/vista-previa', { body })) })
}

// Con la factura del proveedor adjunta va en multipart (el campo "datos" lleva el JSON).
export function useRegistrarCompra() {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: async ({ datos, archivo }: { datos: NuevaCompra; archivo: File | null }) => {
      if (!archivo) return llamar(api.POST('/compras', { body: datos }))
      const form = new FormData()
      form.append('datos', JSON.stringify(datos))
      form.append('soporte', archivo)
      return llamarFetch<Compra>(await fetch('/api/compras', { method: 'POST', body: form, credentials: 'include' }))
    },
    onSuccess: alGuardar,
  })
}

export function useAnularCompra(id: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (motivo: string) => llamar(api.POST('/compras/{id}/anular', { params: { path: { id } }, body: { motivo } })),
    onSuccess: alGuardar,
  })
}
