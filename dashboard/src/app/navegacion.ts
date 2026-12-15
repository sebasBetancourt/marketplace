import { Boxes, Building2, Gift, House, Inbox, LayoutGrid, Store, Tag, UserRound, UsersRound, Warehouse, type LucideIcon } from 'lucide-react'
import type { Rol } from '@/features/auth/roles'

export type ItemNavegacion = {
  ruta: string
  etiqueta: string
  icono: LucideIcon
  roles: Rol[]
  // Otras palabras con las que alguien podría buscar esta sección (Ctrl K).
  sinonimos?: string[]
}

// Qué ve cada rol en el menú. Esto es solo UX: quien decide el acceso es la API.
export const navegacion: ItemNavegacion[] = [
  { ruta: '/', etiqueta: 'Inicio', icono: House, roles: ['superadmin', 'proveedor', 'operador_pedidos'] },
  { ruta: '/pedidos', etiqueta: 'Pedidos', icono: Inbox, roles: ['superadmin', 'proveedor', 'operador_pedidos'], sinonimos: ['ventas', 'órdenes'] },
  { ruta: '/productos', etiqueta: 'Productos', icono: Tag, roles: ['superadmin', 'proveedor'], sinonimos: ['catálogo', 'precios'] },
  { ruta: '/stock', etiqueta: 'Stock', icono: Boxes, roles: ['superadmin', 'proveedor', 'operador_pedidos'], sinonimos: ['inventario', 'existencias'] },
  { ruta: '/bonos', etiqueta: 'Bonos', icono: Gift, roles: ['superadmin', 'proveedor', 'operador_pedidos'], sinonimos: ['descuentos', 'billetera', 'promociones', 'recompensas'] },
  { ruta: '/clientes', etiqueta: 'Clientes', icono: UserRound, roles: ['superadmin', 'proveedor'], sinonimos: ['ferreterías'] },
  { ruta: '/categorias', etiqueta: 'Categorías', icono: LayoutGrid, roles: ['superadmin'] },
  { ruta: '/proveedores', etiqueta: 'Proveedores', icono: Store, roles: ['superadmin'], sinonimos: ['distribuidoras'] },
  { ruta: '/usuarios', etiqueta: 'Usuarios', icono: UsersRound, roles: ['superadmin', 'proveedor'], sinonimos: ['equipo', 'cuentas', 'roles'] },
  { ruta: '/sucursales', etiqueta: 'Sucursales', icono: Warehouse, roles: ['proveedor'], sinonimos: ['puntos de venta', 'sedes', 'vendedores', 'configuración'] },
  { ruta: '/mi-distribuidora', etiqueta: 'Mi distribuidora', icono: Building2, roles: ['proveedor'], sinonimos: ['configuración', 'precios', 'visibilidad', 'whatsapp'] },
]

// Para buscar sin importar mayúsculas ni tildes ("categorias" encuentra "Categorías").
export function normalizar(texto: string) {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}
