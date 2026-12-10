import { Settings } from 'lucide-react'
import { Link } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { DosPasos } from '@/features/cuenta/DosPasos'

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
            className="mt-4 inline-block rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm font-medium text-zinc-800 shadow-xs hover:bg-zinc-50"
          >
            Cambiar contraseña
          </Link>
        </Tarjeta>
      </div>
    </>
  )
}
