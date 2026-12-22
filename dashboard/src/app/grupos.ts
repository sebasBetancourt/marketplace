import type { components } from '@/lib/api/schema'

// Grupos del menú y de los perfiles, por lo que hace cada módulo (docs/diseno.md).
// Los de perfiles vienen de la API (`Modulo.grupo`); `administracion` es solo del
// dueño y no va en perfiles. Un módulo nuevo entra en uno de estos:
//   - Ventas: pedidos, despachos, clientes y bonos (después, mostrador).
//   - Inventario: productos, stock y categorías.
//   - Finanzas: cartera (después, facturación, caja y egresos, compras e informes).
//   - Administración: usuarios, perfiles, sucursales, la distribuidora y los proveedores.
export type GrupoModulo = components['schemas']['Modulo']['grupo']
export type Grupo = GrupoModulo | 'administracion'

export const grupos: { clave: Grupo; etiqueta: string }[] = [
  { clave: 'ventas', etiqueta: 'Ventas' },
  { clave: 'inventario', etiqueta: 'Inventario' },
  { clave: 'finanzas', etiqueta: 'Finanzas' },
  { clave: 'administracion', etiqueta: 'Administración' },
]
