import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { components } from '@/lib/api/schema'
import { api } from '@/lib/api/client'
import { llamar } from '@/lib/api/errores'

export type Informe = components['schemas']['Informe']
export type TablaInforme = components['schemas']['TablaInforme']
export type ColumnaInforme = components['schemas']['ColumnaInforme']
export type InformeDisponible = components['schemas']['InformeDisponible']
export type ClaveInforme = InformeDisponible['clave']

export type FiltroInforme = {
  desde?: string
  hasta?: string
  sucursal?: number
  agrupar?: string
  vista?: 'comercial' | 'fiscal'
  pagina?: number
}

export function useInformesDisponibles() {
  return useQuery({ queryKey: ['informes'], queryFn: () => llamar(api.GET('/informes')) })
}

export function useInforme(clave: ClaveInforme, f: FiltroInforme, o: { habilitado?: boolean } = {}) {
  return useQuery({
    queryKey: ['informe', clave, f],
    queryFn: () => llamar(api.GET('/informes/{clave}', { params: { path: { clave }, query: f } })),
    placeholderData: keepPreviousData,
    enabled: o.habilitado ?? true,
  })
}

// El CSV se descarga directo del navegador (con la cookie de la sesión).
export function enlaceCSV(clave: ClaveInforme, f: FiltroInforme) {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(f)) {
    if (v !== undefined && v !== '' && k !== 'pagina') q.set(k, String(v))
  }
  return `/api/informes/${clave}/csv?${q.toString()}`
}
