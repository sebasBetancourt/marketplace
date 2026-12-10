import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@/lib/api/schema'
import { api } from '@/lib/api/client'
import { llamar } from '@/lib/api/errores'

export type Categoria = components['schemas']['Categoria']
export type DatosCategoria = components['schemas']['DatosCategoria']

// Activas: para el selector de la ficha de producto.
export function useCategorias() {
  return useQuery({
    queryKey: ['categorias', 'activas'],
    queryFn: () => llamar(api.GET('/categorias')),
    staleTime: 10 * 60_000,
  })
}

// Todas, con su número de productos: para la pantalla de administración.
export function useCategoriasAdmin() {
  return useQuery({
    queryKey: ['categorias', 'todas'],
    queryFn: () => llamar(api.GET('/categorias/todas')),
  })
}

// Un cambio en categorías afecta el selector de productos y los nombres que
// muestra la lista de productos.
function useAlGuardar() {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({ queryKey: ['categorias'] })
    void queryClient.invalidateQueries({ queryKey: ['productos'] })
  }
}

export function useCrearCategoria() {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (body: DatosCategoria) => llamar(api.POST('/categorias', { body })),
    onSuccess: alGuardar,
  })
}

export function useEditarCategoria() {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: ({ id, ...body }: DatosCategoria & { id: number }) =>
      llamar(api.PUT('/categorias/{id}', { params: { path: { id } }, body })),
    onSuccess: alGuardar,
  })
}
