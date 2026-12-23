import { useState } from 'react'
import { Scale } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { formatoDia, hoyColombia } from '@/features/cartera/textos'
import { aCentesimas, porcentaje, useRegistrarUsura, useUsuras } from '@/features/mora/api'
import { esErrorApi } from '@/lib/api/errores'

// Tasa de usura (superadmin): la certifica la Superfinanciera cada mes y es el
// tope de los intereses de mora de todas las distribuidoras.
export function UsuraPage() {
  const consulta = useUsuras()
  const registrar = useRegistrarUsura()
  const [desde, setDesde] = useState(() => `${hoyColombia().slice(0, 8)}01`)
  const [tasa, setTasa] = useState('')
  const [error, setError] = useState<{ campo?: string; mensaje: string } | null>(null)

  function enviar() {
    setError(null)
    const ea = aCentesimas(tasa)
    if (!ea) return setError({ campo: 'tasa_ea', mensaje: 'Escribe la tasa efectiva anual, por ejemplo 25,02' })
    registrar.mutate(
      { vigente_desde: desde, tasa_ea: ea },
      {
        onSuccess: () => setTasa(''),
        onError: (e) => setError({ campo: esErrorApi(e) ? e.campo : undefined, mensaje: e.message }),
      },
    )
  }

  return (
    <div className="max-w-3xl">
      <PageHeader titulo="Tasa de usura" icono={Scale} />
      <p className="mb-4 text-sm text-zinc-600">
        Regístrala cada mes, con la fecha desde la que rige. Ningún interés de mora puede superar su equivalente mensual; sin
        tasa registrada no se cobran intereses.
      </p>
      <Tarjeta className="mb-6 p-5">
        <h2 className="mb-4 text-sm font-semibold">Registrar tasa</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo
            etiqueta="Vigente desde"
            type="date"
            value={desde}
            onChange={(e) => setDesde(e.target.value)}
            error={error?.campo === 'vigente_desde' ? error.mensaje : undefined}
          />
          <Campo
            etiqueta="Tasa efectiva anual (%)"
            inputMode="decimal"
            placeholder="25,02"
            value={tasa}
            onChange={(e) => setTasa(e.target.value)}
            ayuda={aCentesimas(tasa) ? `Equivale a ${porcentaje(mensual(aCentesimas(tasa)!))} mensual` : 'La certificada para crédito de consumo y ordinario'}
            error={error?.campo === 'tasa_ea' ? error.mensaje : undefined}
          />
        </div>
        {error && !error.campo && (
          <div className="mt-3">
            <Alerta tipo="error">{error.mensaje}</Alerta>
          </div>
        )}
        <div className="mt-4">
          <Boton cargando={registrar.isPending} onClick={enviar}>
            Registrar tasa
          </Boton>
        </div>
      </Tarjeta>

      <Tarjeta className="overflow-hidden">
        <h2 className="border-b border-zinc-200 px-4 py-3 text-sm font-semibold">Historial</h2>
        {consulta.isError && <p className="px-4 py-6 text-sm text-red-700">{consulta.error.message}</p>}
        {consulta.data?.length === 0 && <p className="px-4 py-6 text-center text-sm text-zinc-500">Todavía no hay tasas registradas.</p>}
        {consulta.data && consulta.data.length > 0 && (
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs text-zinc-600">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">Vigente desde</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Efectiva anual</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Mensual (tope)</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Registró</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {consulta.data.map((u) => (
                <tr key={u.vigente_desde}>
                  <td className="px-4 py-2.5">{formatoDia(u.vigente_desde)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{porcentaje(u.tasa_ea)}</td>
                  <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{porcentaje(u.tasa_mensual)}</td>
                  <td className="px-4 py-2.5 text-zinc-600">{u.creado_por}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Tarjeta>
    </div>
  )
}

// Lo mismo que calcula la API: (1 + EA)^(1/12) − 1, hacia abajo.
function mensual(ea: number) {
  return Math.floor((Math.pow(1 + ea / 10_000, 1 / 12) - 1) * 10_000)
}
