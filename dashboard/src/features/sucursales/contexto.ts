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

export function claveGuardada(usuarioId: number) {
  return `star.sucursal.v1:${usuarioId}`
}
