import { createContext, useContext } from 'react'
import type { Usuario } from '@/features/auth/roles'

// RequiereSesion pone aquí el usuario solo cuando hay sesión válida. Las
// pantallas lo leen del contexto (no del caché de Query), así nunca lo ven
// vacío durante el instante en que la sesión se acaba y se redirige al login.
export const UsuarioContexto = createContext<Usuario | null>(null)

export function useUsuario(): Usuario {
  const usuario = useContext(UsuarioContexto)
  if (!usuario) throw new Error('useUsuario se usó fuera de RequiereSesion')
  return usuario
}
