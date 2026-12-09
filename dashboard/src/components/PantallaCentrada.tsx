import type { ReactNode } from 'react'

// Marco de las pantallas sin menú: login, 2FA, cambio de contraseña.
export function PantallaCentrada({ titulo, subtitulo, children }: { titulo: string; subtitulo?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
        <p className="text-sm font-semibold text-marca">Marketplace · Dashboard</p>
        <h1 className="mt-4 text-xl font-semibold">{titulo}</h1>
        {subtitulo && <p className="mt-1 text-sm text-zinc-500">{subtitulo}</p>}
        <div className="mt-6">{children}</div>
      </div>
    </div>
  )
}
