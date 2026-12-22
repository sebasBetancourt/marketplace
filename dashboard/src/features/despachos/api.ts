import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@/lib/api/schema'
import { api } from '@/lib/api/client'
import { llamar } from '@/lib/api/errores'
import { useSucursalActual } from '@/features/sucursales/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import type { Usuario } from '@/features/auth/roles'

export type Guia = components['schemas']['Guia']
export type Despacho = components['schemas']['Despacho']
export type FiltroGuia = 'con' | 'sin'

// Quien genera, anula y comparte guías: Despachos (gestionar) o Pedidos (gestionar), en una cuenta.
export function generaGuias(usuario: Usuario) {
  return gestionaEnCuenta(usuario, 'despachos:gestionar') || gestionaEnCuenta(usuario, 'pedidos:gestionar')
}

// Generar o anular una guía cambia el pedido (su guía) y la lista de despachos.
function useAlGuardar() {
  const queryClient = useQueryClient()
  return () => {
    for (const k of ['guia', 'despachos', 'pedido', 'pedidos']) {
      void queryClient.invalidateQueries({ queryKey: [k] })
    }
  }
}

export function useDespachos(guia?: FiltroGuia) {
  const { parametro: sucursal } = useSucursalActual()
  return useQuery({
    queryKey: ['despachos', guia, sucursal],
    queryFn: () => llamar(api.GET('/despachos', { params: { query: { guia, sucursal } } })),
    placeholderData: keepPreviousData,
  })
}

export function useGuia(id: number) {
  return useQuery({
    queryKey: ['guia', id],
    queryFn: () => llamar(api.GET('/guias/{id}', { params: { path: { id } } })),
  })
}

export function useGenerarGuia(subpedidoId: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (body: { despachador_nombre: string; despachador_cedula?: string; notas?: string }) =>
      llamar(api.POST('/despachos/{id}/guia', { params: { path: { id: subpedidoId } }, body })),
    onSuccess: alGuardar,
  })
}

export function useAnularGuia(id: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (motivo: string) => llamar(api.POST('/guias/{id}/anular', { params: { path: { id } }, body: { motivo } })),
    onSuccess: alGuardar,
  })
}

// El token solo se ve en la respuesta: el panel arma el enlace de la tienda.
export function useCompartirGuia(id: number) {
  return useMutation({
    mutationFn: () => llamar(api.POST('/guias/{id}/enlace', { params: { path: { id } } })),
  })
}
