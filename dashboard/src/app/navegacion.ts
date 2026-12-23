import {
  BadgeDollarSign,
  Banknote,
  BarChart3,
  Boxes,
  Building2,
  FileText,
  Gift,
  House,
  Inbox,
  LayoutGrid,
  Plug,
  Scale,
  ShieldCheck,
  ShoppingBag,
  ShoppingBasket,
  Store,
  Tag,
  Truck,
  UserRound,
  UsersRound,
  Wallet,
  Warehouse,
  type LucideIcon,
} from 'lucide-react'
import type { Grupo } from '@/app/grupos'
import type { Usuario } from '@/features/auth/roles'

export type ItemNavegacion = {
  ruta: string
  etiqueta: string
  icono: LucideIcon
  // Grupo del menú (app/grupos.ts). Sin grupo: arriba, suelto (Inicio).
  grupo?: Grupo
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
  // Ventas
  { ruta: '/pedidos', etiqueta: 'Pedidos', icono: Inbox, grupo: 'ventas', permisos: ['pedidos:ver'], sinonimos: ['ventas', 'órdenes'] },
  { ruta: '/despachos', etiqueta: 'Despachos', icono: Truck, grupo: 'ventas', permisos: ['despachos:ver'], sinonimos: ['guías', 'entregas', 'envíos', 'repartos', 'domicilios'] },
  { ruta: '/clientes', etiqueta: 'Clientes', icono: UserRound, grupo: 'ventas', permisos: ['clientes:ver'], sinonimos: ['ferreterías'] },
  { ruta: '/bonos', etiqueta: 'Bonos', icono: Gift, grupo: 'ventas', permisos: ['bonos:ver'], sinonimos: ['descuentos', 'billetera', 'promociones', 'recompensas'] },
  { ruta: '/vendedores', etiqueta: 'Vendedores', icono: BadgeDollarSign, grupo: 'ventas', permisos: ['clientes:ver'], soloCuenta: true, sinonimos: ['comisiones', 'asesores', 'ventas por vendedor'] },
  { ruta: '/mostrador', etiqueta: 'Mostrador', icono: ShoppingBasket, grupo: 'ventas', permisos: ['mostrador:ver'], sinonimos: ['punto de venta', 'pos', 'vender', 'caja registradora', 'recibo'] },
  // Inventario
  { ruta: '/productos', etiqueta: 'Productos', icono: Tag, grupo: 'inventario', permisos: ['productos:ver', 'productos:editar'], sinonimos: ['catálogo', 'precios'] },
  { ruta: '/stock', etiqueta: 'Stock', icono: Boxes, grupo: 'inventario', permisos: ['stock:ver'], sinonimos: ['inventario', 'existencias'] },
  { ruta: '/categorias', etiqueta: 'Categorías', icono: LayoutGrid, grupo: 'inventario', permisos: ['categorias:administrar'] },
  // Finanzas
  { ruta: '/cartera', etiqueta: 'Cartera', icono: Wallet, grupo: 'finanzas', permisos: ['cartera:ver'], sinonimos: ['cobros', 'pagos', 'crédito', 'recibos', 'deudas', 'cuentas por cobrar'] },
  { ruta: '/caja', etiqueta: 'Caja', icono: Banknote, grupo: 'finanzas', permisos: ['caja:ver', 'mostrador:ver'], sinonimos: ['efectivo', 'egresos', 'gastos', 'cierre', 'turno', 'consignación', 'bancos'] },
  { ruta: '/facturacion', etiqueta: 'Facturación', icono: FileText, grupo: 'finanzas', permisos: ['facturacion:ver'], sinonimos: ['factura electrónica', 'DIAN', 'notas crédito', 'notas débito', 'factus', 'CUFE'] },
  { ruta: '/compras', etiqueta: 'Compras', icono: ShoppingBag, grupo: 'finanzas', permisos: ['compras:ver'], soloCuenta: true, sinonimos: ['documento soporte', 'proveedores', 'terceros', 'retenciones', 'gastos', 'mercancía'] },
  { ruta: '/informes', etiqueta: 'Informes', icono: BarChart3, grupo: 'finanzas', permisos: ['informes:ver'], soloCuenta: true, sinonimos: ['reportes', 'ventas', 'IVA', 'exportar', 'CSV', 'Excel', 'recaudo', 'cartera'] },
  // Administración
  { ruta: '/usuarios', etiqueta: 'Usuarios', icono: UsersRound, grupo: 'administracion', permisos: ['usuarios:administrar'], sinonimos: ['equipo', 'cuentas', 'roles'] },
  { ruta: '/perfiles', etiqueta: 'Perfiles', icono: ShieldCheck, grupo: 'administracion', permisos: ['usuarios:administrar'], soloCuenta: true, sinonimos: ['permisos', 'equipo', 'accesos'] },
  { ruta: '/sucursales', etiqueta: 'Sucursales', icono: Warehouse, grupo: 'administracion', permisos: ['sucursales:administrar'], sinonimos: ['puntos de venta', 'sedes', 'vendedores', 'configuración'] },
  { ruta: '/integraciones', etiqueta: 'Integraciones', icono: Plug, grupo: 'administracion', permisos: ['distribuidora:configurar'], soloCuenta: true, sinonimos: ['factus', 'conexiones', 'credenciales', 'API'] },
  { ruta: '/mi-distribuidora', etiqueta: 'Mi distribuidora', icono: Building2, grupo: 'administracion', permisos: ['distribuidora:configurar'], sinonimos: ['configuración', 'precios', 'visibilidad', 'whatsapp'] },
  { ruta: '/proveedores', etiqueta: 'Proveedores', icono: Store, grupo: 'administracion', permisos: ['proveedores:administrar'], sinonimos: ['distribuidoras'] },
  { ruta: '/usura', etiqueta: 'Tasa de usura', icono: Scale, grupo: 'administracion', permisos: ['proveedores:administrar'], sinonimos: ['intereses', 'mora', 'superfinanciera'] },
]

export function visible(item: ItemNavegacion, usuario: Usuario) {
  if (item.soloCuenta && usuario.proveedor_id === null) return false
  return !item.permisos || item.permisos.some((p) => usuario.permisos.includes(p))
}

// Para buscar sin importar mayúsculas ni tildes ("categorias" encuentra "Categorías").
export function normalizar(texto: string) {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}
