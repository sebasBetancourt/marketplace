import { Link } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { DosPasos } from '@/features/cuenta/DosPasos'

export function SeguridadPage() {
  return (
    <>
      <PageHeader titulo="Seguridad de la cuenta" />
      <div className="flex max-w-3xl flex-col gap-6">
        <DosPasos />
        <section className="rounded-xl border border-zinc-200 bg-white p-6">
          <h2 className="text-lg font-semibold">Contraseña</h2>
          <p className="mt-1 text-sm text-zinc-600">Al cambiarla se cierran tus sesiones en otros dispositivos.</p>
          <Link to="/cambiar-password" className="mt-4 inline-block text-sm font-medium text-marca hover:underline">
            Cambiar contraseña
          </Link>
        </section>
      </div>
    </>
  )
}
