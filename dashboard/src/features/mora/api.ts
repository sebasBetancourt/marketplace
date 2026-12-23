import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@/lib/api/schema'
import { api } from '@/lib/api/client'
import { llamar } from '@/lib/api/errores'
import { useSucursalActual } from '@/features/sucursales/contexto'

// Intereses de mora, usura y configuración (fase 10, docs/plan-fase10-mora-entrega.md).
export type InteresMora = components['schemas']['InteresMora']
export type ConfigMora = components['schemas']['ConfigMora']
export type TasaUsura = components['schemas']['TasaUsura']
export type TasaMoraCliente = components['schemas']['TasaMoraCliente']
export type EstadoInteres = InteresMora['estado']

// Las tasas viajan en centésimas de punto: 187 → "1,87 %".
export function porcentaje(c: number) {
  return `${(c / 100).toLocaleString('es-CO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`
}

// "1,5" → 150; vacío o inválido → null.
export function aCentesimas(texto: string): number | null {
  const n = Number(texto.trim().replace(',', '.'))
  if (texto.trim() === '' || !Number.isFinite(n) || n < 0) return null
  return Math.round(n * 100)
}

export function deCentesimas(c: number) {
  return (c / 100).toLocaleString('es-CO', { maximumFractionDigits: 2, useGrouping: false })
}

function useAlGuardar() {
  const queryClient = useQueryClient()
  return () => {
    for (const k of ['intereses', 'cartera', 'estado-cuenta', 'mora-config', 'tasa-mora', 'usura', 'documentos']) {
      void queryClient.invalidateQueries({ queryKey: [k] })
    }
  }
}

export function useIntereses(estado: EstadoInteres, pagina: number) {
  const { parametro: sucursal } = useSucursalActual()
  return useQuery({
    queryKey: ['intereses', estado, pagina, sucursal],
    queryFn: () => llamar(api.GET('/mora/intereses', { params: { query: { estado, pagina, sucursal } } })),
    placeholderData: keepPreviousData,
  })
}

export function useAprobarInteres() {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (id: number) => llamar(api.POST('/mora/intereses/{id}/aprobar', { params: { path: { id } } })),
    onSuccess: alGuardar,
  })
}

export function useAprobarIntereses() {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (ids: number[]) => llamar(api.POST('/mora/intereses/aprobar', { body: { ids } })),
    onSettled: alGuardar,
  })
}

export function useDescartarInteres() {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: ({ id, motivo }: { id: number; motivo: string }) =>
      llamar(api.POST('/mora/intereses/{id}/descartar', { params: { path: { id } }, body: { motivo } })),
    onSuccess: alGuardar,
  })
}

export function useCalcularMora() {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: () => llamar(api.POST('/mora/calcular')),
    onSuccess: alGuardar,
  })
}

export function useConfigMora(habilitado = true) {
  return useQuery({
    queryKey: ['mora-config'],
    queryFn: () => llamar(api.GET('/mora/config')),
    enabled: habilitado,
  })
}

export function useConfigurarMoraSucursal(id: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (body: { tasa_mora_mensual: number; dias_perdida_bono: number; foto_entrega_obligatoria: boolean }) =>
      llamar(api.PUT('/mora/sucursales/{id}', { params: { path: { id } }, body })),
    onSuccess: alGuardar,
  })
}

export function useTasaMoraCliente(clienteId: number, sucursalId: number | undefined) {
  return useQuery({
    queryKey: ['tasa-mora', clienteId, sucursalId],
    queryFn: () =>
      llamar(api.GET('/mora/clientes/{id}/tasa', { params: { path: { id: clienteId }, query: { sucursal: sucursalId! } } })),
    enabled: sucursalId !== undefined,
  })
}

export function useFijarTasaMoraCliente(clienteId: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (body: { sucursal_id: number; tasa: number | null }) =>
      llamar(api.PUT('/mora/clientes/{id}/tasa', { params: { path: { id: clienteId } }, body })),
    onSuccess: alGuardar,
  })
}

export function useUsuras() {
  return useQuery({ queryKey: ['usura'], queryFn: () => llamar(api.GET('/mora/usura')) })
}

export function useRegistrarUsura() {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (body: { vigente_desde: string; tasa_ea: number }) => llamar(api.POST('/mora/usura', { body })),
    onSuccess: alGuardar,
  })
}
