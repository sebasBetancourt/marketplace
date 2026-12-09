import type { components } from '@/lib/api/schema'

export type Usuario = components['schemas']['Usuario']

// Roles que entran al dashboard. `cliente` usa la tienda (shop): la API no lo
// deja iniciar sesión por el canal dashboard.
export type Rol = Exclude<components['schemas']['Rol'], 'cliente'>

export const etiquetaRol: Record<components['schemas']['Rol'], string> = {
  superadmin: 'Superadmin',
  proveedor: 'Distribuidora',
  operador_pedidos: 'Operador de pedidos',
  cliente: 'Ferretería',
}
