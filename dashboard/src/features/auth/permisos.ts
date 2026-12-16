import type { Usuario } from '@/features/auth/roles'

// Si la sesión tiene un permiso (los efectivos que devuelve /auth/me: con
// perfil, los del perfil). Es UX: quien decide es la API.
export function puede(usuario: Usuario, permiso: string) {
  return usuario.permisos.includes(permiso)
}

// Crear y editar en el catálogo, stock o bonos es de un usuario de una cuenta
// (dueño o equipo) con el permiso. El superadmin solo modera.
export function gestionaEnCuenta(usuario: Usuario, permiso: string) {
  return usuario.proveedor_id !== null && puede(usuario, permiso)
}
