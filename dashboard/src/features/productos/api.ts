import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@/lib/api/schema'
import { api } from '@/lib/api/client'
import { ErrorApi, llamar } from '@/lib/api/errores'
import { useSucursalActual } from '@/features/sucursales/contexto'

export type Producto = components['schemas']['Producto']
export type DatosProducto = components['schemas']['DatosProducto']
export type EstadoProducto = components['schemas']['EstadoProducto']
export type CrearProducto = components['schemas']['CrearProductoRequest']

export type FiltroProductos = {
  // Sucursal fija (por ejemplo, la de una regla de bono). Sin ella, la del selector.
  sucursal?: number
  q?: string
  estado?: EstadoProducto
  pagina?: number
}

export const POR_PAGINA = 50

export function useProductos(f: FiltroProductos, opciones: { habilitado?: boolean } = {}) {
  // La sucursal elegida en el selector del panel filtra la lista.
  const { parametro } = useSucursalActual()
  const sucursal = f.sucursal ?? parametro
  return useQuery({
    enabled: opciones.habilitado ?? true,
    queryKey: ['productos', f, sucursal],
    queryFn: () =>
      llamar(
        api.GET('/productos', {
          params: {
            query: { q: f.q || undefined, estado: f.estado, pagina: f.pagina, por_pagina: POR_PAGINA, sucursal },
          },
        }),
      ),
    // Al cambiar de pestaña o de página se deja la tabla anterior mientras carga la nueva.
    placeholderData: keepPreviousData,
  })
}

export function useProducto(id: number | undefined) {
  return useQuery({
    queryKey: ['producto', id],
    queryFn: () => llamar(api.GET('/productos/{id}', { params: { path: { id: id! } } })),
    enabled: id !== undefined,
  })
}

// Después de cualquier cambio se refresca la lista y se guarda la ficha nueva.
function useAlGuardar() {
  const queryClient = useQueryClient()
  return (p: Producto) => {
    queryClient.setQueryData(['producto', p.id], p)
    void queryClient.invalidateQueries({ queryKey: ['productos'] })
  }
}

export function useCrearProducto() {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (body: CrearProducto) => llamar(api.POST('/productos', { body })),
    onSuccess: alGuardar,
  })
}

export function useEditarProducto(id: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (body: DatosProducto) => llamar(api.PUT('/productos/{id}', { params: { path: { id } }, body })),
    onSuccess: alGuardar,
  })
}

export function useBloquearProducto(id: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (motivo: string) =>
      llamar(api.POST('/productos/{id}/bloquear', { params: { path: { id } }, body: { motivo } })),
    onSuccess: alGuardar,
  })
}

export type ImagenProducto = components['schemas']['ImagenProducto']
export type ResultadoImportacion = components['schemas']['ResultadoImportacion']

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

export function useImportarProductos() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ csv, sucursalId }: { csv: File; sucursalId?: number }) => {
      const body = new FormData()
      body.append('csv', csv)
      if (sucursalId) body.append('sucursal_id', String(sucursalId))
      return llamarFetch<ResultadoImportacion>(
        await fetch('/api/productos/importar', { method: 'POST', body, credentials: 'include' }),
      )
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['productos'] })
    },
  })
}

export function useSubirImagen(productoId: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (foto: File) => {
      const body = new FormData()
      body.append('foto', foto)
      return llamarFetch<ImagenProducto>(
        await fetch(`/api/productos/${productoId}/imagenes`, { method: 'POST', body, credentials: 'include' }),
      )
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['producto', productoId] })
    },
  })
}

export function useQuitarImagen(productoId: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (imagenId: number) => {
      await llamarFetch<void>(
        await fetch(`/api/productos/${productoId}/imagenes/${imagenId}`, { method: 'DELETE', credentials: 'include' }),
      )
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['producto', productoId] })
    },
  })
}

export function useDesbloquearProducto(id: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: () => llamar(api.POST('/productos/{id}/desbloquear', { params: { path: { id } } })),
    onSuccess: alGuardar,
  })
}
