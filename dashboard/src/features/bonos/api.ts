import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@/lib/api/schema'
import { api } from '@/lib/api/client'
import { llamar } from '@/lib/api/errores'

export type ReglaBono = components['schemas']['ReglaBono']
export type DatosReglaBono = components['schemas']['DatosReglaBono']
export type AlcanceBono = components['schemas']['AlcanceBono']

export function useReglasBono(activa?: boolean) {
  return useQuery({
    queryKey: ['reglas-bono', activa],
    queryFn: () => llamar(api.GET('/bonos/reglas', { params: { query: { activa } } })),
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
  return useQuery({
    queryKey: ['billetera-cliente', clienteId],
    queryFn: () => llamar(api.GET('/bonos/clientes/{id}', { params: { path: { id: clienteId }, query: { por_pagina: 20 } } })),
    enabled: habilitada,
  })
}

export function useAjustarBilletera(clienteId: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: { monto: number; motivo: string }) =>
      llamar(api.POST('/bonos/clientes/{id}/ajustes', { params: { path: { id: clienteId } }, body })),
    onSuccess: (b) => queryClient.setQueryData(['billetera-cliente', clienteId], b),
  })
}

export type ReporteBonos = components['schemas']['ReporteBonos']

export function useReporteBonos(desde: string, hasta: string) {
  return useQuery({
    queryKey: ['reporte-bonos', desde, hasta],
    queryFn: () => llamar(api.GET('/bonos/reporte', { params: { query: { desde, hasta } } })),
  })
}
