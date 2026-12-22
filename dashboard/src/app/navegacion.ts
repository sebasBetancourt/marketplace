import { Boxes, Building2, Gift, House, Inbox, LayoutGrid, ShieldCheck, Store, Tag, Truck, UserRound, UsersRound, Wallet, Warehouse, type LucideIcon } from 'lucide-react'
import type { Usuario } from '@/features/auth/roles'

export type ItemNavegacion = {
  ruta: string
  etiqueta: string
  icono: LucideIcon
  // Se muestra si la sesión tiene al menos uno de estos permisos (los
  // efectivos: con perfil, los del perfil). Sin permisos: todos lo ven.
  permisos?: string[]
  // Solo para usuarios de una cuenta (no el superadmin).
  soloCuenta?: boolean
  // Otras palabras con las que alguien podría buscar esta sección (Ctrl K).
  sinonimos?: string[]
}

// Qué ve cada usuario en el menú. Esto es solo UX: quien decide el acceso es la API.
export const navegacion: ItemNavegacion[] = [
  { ruta: '/', etiqueta: 'Inicio', icono: House },
  { ruta: '/pedidos', etiqueta: 'Pedidos', icono: Inbox, permisos: ['pedidos:ver'], sinonimos: ['ventas', 'órdenes'] },
  { ruta: '/despachos', etiqueta: 'Despachos', icono: Truck, permisos: ['despachos:ver'], sinonimos: ['guías', 'entregas', 'envíos', 'repartos', 'domicilios'] },
  { ruta: '/productos', etiqueta: 'Productos', icono: Tag, permisos: ['productos:ver', 'productos:editar'], sinonimos: ['catálogo', 'precios'] },
  { ruta: '/stock', etiqueta: 'Stock', icono: Boxes, permisos: ['stock:ver'], sinonimos: ['inventario', 'existencias'] },
  { ruta: '/bonos', etiqueta: 'Bonos', icono: Gift, permisos: ['bonos:ver'], sinonimos: ['descuentos', 'billetera', 'promociones', 'recompensas'] },
  { ruta: '/clientes', etiqueta: 'Clientes', icono: UserRound, permisos: ['clientes:ver'], sinonimos: ['ferreterías'] },
  { ruta: '/cartera', etiqueta: 'Cartera', icono: Wallet, permisos: ['cartera:ver'], sinonimos: ['cobros', 'pagos', 'crédito', 'recibos', 'deudas', 'cuentas por cobrar'] },
  { ruta: '/categorias', etiqueta: 'Categorías', icono: LayoutGrid, permisos: ['categorias:administrar'] },
  { ruta: '/proveedores', etiqueta: 'Proveedores', icono: Store, permisos: ['proveedores:administrar'], sinonimos: ['distribuidoras'] },
  { ruta: '/usuarios', etiqueta: 'Usuarios', icono: UsersRound, permisos: ['usuarios:administrar'], sinonimos: ['equipo', 'cuentas', 'roles'] },
  { ruta: '/perfiles', etiqueta: 'Perfiles', icono: ShieldCheck, permisos: ['usuarios:administrar'], soloCuenta: true, sinonimos: ['permisos', 'equipo', 'accesos'] },
  { ruta: '/sucursales', etiqueta: 'Sucursales', icono: Warehouse, permisos: ['sucursales:administrar'], sinonimos: ['puntos de venta', 'sedes', 'vendedores', 'configuración'] },
  { ruta: '/mi-distribuidora', etiqueta: 'Mi distribuidora', icono: Building2, permisos: ['distribuidora:configurar'], sinonimos: ['configuración', 'precios', 'visibilidad', 'whatsapp'] },
]

export function visible(item: ItemNavegacion, usuario: Usuario) {
  if (item.soloCuenta && usuario.proveedor_id === null) return false
  return !item.permisos || item.permisos.some((p) => usuario.permisos.includes(p))
}

// Para buscar sin importar mayúsculas ni tildes ("categorias" encuentra "Categorías").
export function normalizar(texto: string) {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}
