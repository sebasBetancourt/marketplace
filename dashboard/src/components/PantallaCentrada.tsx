import type { ReactNode } from 'react'
import { Logo } from '@/components/Logo'

// Marco de las pantallas sin menú: login, 2FA, cambio de contraseña.
export function PantallaCentrada({ titulo, subtitulo, children }: { titulo: string; subtitulo?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-tinta px-4">
      <div className="w-full max-w-sm overflow-hidden rounded-xl bg-white shadow-xl">
        <div className="h-1.5 bg-marca" aria-hidden="true" />
        <div className="p-6">
          <div className="flex items-center gap-3">
            <Logo tamano={48} className="ring-1 ring-zinc-200" />
            <div>
              <p className="text-sm font-bold tracking-wide text-tinta">S.T.A.R</p>
              <p className="text-xs text-zinc-500">Dashboard</p>
            </div>
          </div>
          <h1 className="mt-6 text-xl font-semibold">{titulo}</h1>
          {subtitulo && <p className="mt-1 text-sm text-zinc-500">{subtitulo}</p>}
          <div className="mt-6">{children}</div>
        </div>
      </div>
    </div>
  )
}
