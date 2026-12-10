import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@/lib/api/schema'
import { api } from '@/lib/api/client'
import { llamar } from '@/lib/api/errores'

export type Producto = components['schemas']['Producto']
export type DatosProducto = components['schemas']['DatosProducto']
export type EstadoProducto = components['schemas']['EstadoProducto']
export type CrearProducto = components['schemas']['CrearProductoRequest']

export type FiltroProductos = {
  q?: string
  estado?: EstadoProducto
  pagina?: number
}

export const POR_PAGINA = 50

export function useProductos(f: FiltroProductos, opciones: { habilitado?: boolean } = {}) {
  return useQuery({
    enabled: opciones.habilitado ?? true,
    queryKey: ['productos', f],
    queryFn: () =>
      llamar(
        api.GET('/productos', {
          params: { query: { q: f.q || undefined, estado: f.estado, pagina: f.pagina, por_pagina: POR_PAGINA } },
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

export function useDesbloquearProducto(id: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: () => llamar(api.POST('/productos/{id}/desbloquear', { params: { path: { id } } })),
    onSuccess: alGuardar,
  })
}
