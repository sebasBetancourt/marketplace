import { createContext, useContext } from 'react'
import type { Sucursal } from '@/features/sucursales/api'

export type SucursalActual = {
  // Sucursales que el usuario puede ver (vacío mientras carga o si no aplica).
  sucursales: Sucursal[]
  // La elegida en el selector; null = todas.
  actual: Sucursal | null
  elegir: (id: number | null) => void
  // Para mandar a la API como ?sucursal= (undefined = todas las permitidas).
  parametro: number | undefined
}

export const SucursalContexto = createContext<SucursalActual>({
  sucursales: [],
  actual: null,
  elegir: () => {},
  parametro: undefined,
})

export function useSucursalActual() {
  return useContext(SucursalContexto)
}

// Sucursal por defecto al crear algo: la elegida en el selector o, en "Todas",
// la principal (o la primera que el usuario ve).
export function sucursalPorDefecto(s: SucursalActual): number | undefined {
  return s.actual?.id ?? s.sucursales.find((x) => x.es_principal)?.id ?? s.sucursales[0]?.id
}

export function claveGuardada(usuarioId: number) {
  return `star.sucursal.v1:${usuarioId}`
}
