import { Settings } from 'lucide-react'
import { Link } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { DosPasos } from '@/features/cuenta/DosPasos'
import { claseBoton } from '@/components/ui/claseBoton'

export function SeguridadPage() {
  return (
    <>
      <PageHeader titulo="Seguridad de la cuenta" icono={Settings} />
      <div className="flex flex-col gap-4">
        <DosPasos />
        <Tarjeta className="p-5">
          <h2 className="text-sm font-semibold">Contraseña</h2>
          <p className="mt-1 text-sm text-zinc-600">Al cambiarla se cierran tus sesiones en otros dispositivos.</p>
          <Link
            to="/cambiar-password"
            className={`${claseBoton('secundario')} mt-4`}
          >
            Cambiar contraseña
          </Link>
        </Tarjeta>
      </div>
    </>
  )
}
