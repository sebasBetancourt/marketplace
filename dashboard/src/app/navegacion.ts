import type { Rol } from '@/features/auth/roles'

export type ItemNavegacion = {
  ruta: string
  etiqueta: string
  roles: Rol[]
}

// Qué ve cada rol en el menú. Esto es solo UX: quien decide el acceso es la API.
export const navegacion: ItemNavegacion[] = [
  { ruta: '/', etiqueta: 'Inicio', roles: ['superadmin', 'proveedor', 'operador_pedidos'] },
  { ruta: '/pedidos', etiqueta: 'Pedidos', roles: ['superadmin', 'proveedor', 'operador_pedidos'] },
  { ruta: '/productos', etiqueta: 'Productos', roles: ['superadmin', 'proveedor'] },
  { ruta: '/stock', etiqueta: 'Stock', roles: ['superadmin', 'proveedor'] },
  { ruta: '/clientes', etiqueta: 'Clientes', roles: ['superadmin', 'proveedor'] },
  { ruta: '/categorias', etiqueta: 'Categorías', roles: ['superadmin'] },
  { ruta: '/proveedores', etiqueta: 'Proveedores', roles: ['superadmin'] },
  { ruta: '/usuarios', etiqueta: 'Usuarios', roles: ['superadmin', 'proveedor'] },
]
