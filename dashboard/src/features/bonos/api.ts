import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@/lib/api/schema'
import { api } from '@/lib/api/client'
import { llamar } from '@/lib/api/errores'
import { useSucursalActual } from '@/features/sucursales/contexto'

export type ReglaBono = components['schemas']['ReglaBono']
export type DatosReglaBono = components['schemas']['DatosReglaBono']
export type AlcanceBono = components['schemas']['AlcanceBono']

export function useReglasBono(activa?: boolean) {
  // La sucursal elegida en el selector del panel filtra las reglas.
  const { parametro: sucursal } = useSucursalActual()
  return useQuery({
    queryKey: ['reglas-bono', activa, sucursal],
    queryFn: () => llamar(api.GET('/bonos/reglas', { params: { query: { activa, sucursal } } })),
  })
}

export function useReglaBono(id: number | undefined) {
  return useQuery({
    queryKey: ['regla-bono', id],
    queryFn: () => llamar(api.GET('/bonos/reglas/{id}', { params: { path: { id: id! } } })),
    enabled: id !== undefined,
  })
}

function useAlGuardar() {
  const queryClient = useQueryClient()
  return (r: ReglaBono) => {
    queryClient.setQueryData(['regla-bono', r.id], r)
    void queryClient.invalidateQueries({ queryKey: ['reglas-bono'] })
  }
}

export function useCrearReglaBono() {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (body: DatosReglaBono) => llamar(api.POST('/bonos/reglas', { body })),
    onSuccess: alGuardar,
  })
}

export function useEditarReglaBono(id: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (body: DatosReglaBono) => llamar(api.PUT('/bonos/reglas/{id}', { params: { path: { id } }, body })),
    onSuccess: alGuardar,
  })
}

export type BilleteraPanel = components['schemas']['BilleteraPanel']
export type MovimientoBilletera = components['schemas']['MovimientoBilletera']

export function useBilleteraCliente(clienteId: number, habilitada = true) {
  const { parametro: sucursal } = useSucursalActual()
  return useQuery({
    queryKey: ['billetera-cliente', clienteId, sucursal],
    queryFn: () =>
      llamar(api.GET('/bonos/clientes/{id}', { params: { path: { id: clienteId }, query: { por_pagina: 20, sucursal } } })),
    enabled: habilitada,
  })
}

export function useAjustarBilletera(clienteId: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: { monto: number; motivo: string; sucursal_id?: number }) =>
      llamar(api.POST('/bonos/clientes/{id}/ajustes', { params: { path: { id: clienteId } }, body })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['billetera-cliente', clienteId] }),
  })
}

export type ReporteBonos = components['schemas']['ReporteBonos']

export function useReporteBonos(desde: string, hasta: string) {
  const { parametro: sucursal } = useSucursalActual()
  return useQuery({
    queryKey: ['reporte-bonos', desde, hasta, sucursal],
    queryFn: () => llamar(api.GET('/bonos/reporte', { params: { query: { desde, hasta, sucursal } } })),
  })
}
