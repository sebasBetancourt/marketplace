import { UsersRound } from 'lucide-react'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'

export function UsuariosPage() {
  return (
    <>
      <PageHeader titulo="Usuarios" icono={UsersRound} />
      <EstadoVacio
        icono={UsersRound}
        titulo="Administra quién entra al dashboard"
        descripcion="Crea cuentas para tu equipo, asígnales un rol y restablece contraseñas cuando alguien la olvide."
        proximamente
      />
    </>
  )
}
