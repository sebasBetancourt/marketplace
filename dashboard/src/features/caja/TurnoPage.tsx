import { ArrowLeft, Printer, Wallet } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { Logo } from '@/components/Logo'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { useTurno } from '@/features/caja/api'
import { TotalesTurno } from '@/features/caja/CajaPage'
import { esErrorApi } from '@/lib/api/errores'
import { formatoFechaHora } from '@/lib/fecha'
import { formatoCOP } from '@/lib/formato'

// Comprobante del turno: lo que entró y salió, lo esperado, lo contado y la diferencia.
export function TurnoPage() {
  const { id } = useParams()
  const consulta = useTurno(Number(id))
  const t = consulta.data

  if (consulta.isError) {
    return esErrorApi(consulta.error, 404) ? (
      <EstadoVacio icono={Wallet} titulo="No encontramos este turno" descripcion="Puede que sea de otra sucursal." />
    ) : (
      <Alerta tipo="error">No pudimos cargar el turno. {consulta.error.message}</Alerta>
    )
  }
  if (!t) return <div className="h-64 animate-pulse rounded-xl bg-white" aria-label="Cargando turno" />

  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-2 print:hidden">
        <Link to="/caja" className="inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
          <ArrowLeft className="size-4" aria-hidden="true" /> Caja
        </Link>
        <Boton variante="secundario" onClick={() => window.print()}>
          <Printer className="mr-1.5 size-4" aria-hidden="true" /> Imprimir
        </Boton>
      </div>
      <Tarjeta className="mx-auto max-w-2xl p-6 text-sm print:max-w-none print:border-0 print:p-0">
        <header className="mb-4 flex items-start justify-between gap-4 border-b border-zinc-200 pb-4">
          <div className="flex items-center gap-3">
            <Logo tamano={36} />
            <div>
              <p className="font-semibold">{t.sucursal}</p>
              <p className="text-xs text-zinc-500">{t.abierto ? 'Turno de caja abierto' : 'Cierre de caja'}</p>
            </div>
          </div>
          <div className="text-right text-zinc-600">
            <p>Abrió {t.abierto_por}, {formatoFechaHora(t.abierto_en)}</p>
            {t.cerrado_en && (
              <p>
                Cerró {t.cerrado_por}, {formatoFechaHora(t.cerrado_en)}
              </p>
            )}
          </div>
        </header>
        <TotalesTurno turno={t} />
        {!t.abierto && t.contado !== null && t.diferencia !== null && (
          <dl className="mt-4 flex flex-col gap-1 border-t border-zinc-200 pt-3">
            <div className="flex justify-between">
              <dt className="text-zinc-600">Contado</dt>
              <dd className="font-semibold tabular-nums">{formatoCOP(t.contado)}</dd>
            </div>
            <div className={`flex justify-between font-semibold ${t.diferencia === 0 ? 'text-green-800' : 'text-red-700'}`}>
              <dt>{t.diferencia === 0 ? 'Cuadró' : t.diferencia > 0 ? 'Sobrante' : 'Faltante'}</dt>
              <dd className="tabular-nums">{formatoCOP(Math.abs(t.diferencia))}</dd>
            </div>
            {t.nota_cierre && <p className="text-zinc-700">Nota: {t.nota_cierre}</p>}
          </dl>
        )}
        <p className="mt-4 text-xs text-zinc-500 print:hidden">
          <Link to={`/caja/movimientos?turno=${t.id}`} className="underline">
            Ver cada movimiento del turno
          </Link>
        </p>
        <footer className="mt-10 grid grid-cols-2 gap-8 text-xs text-zinc-500">
          <p className="border-t border-zinc-400 pt-1 text-center">Entrega</p>
          <p className="border-t border-zinc-400 pt-1 text-center">Recibe</p>
        </footer>
      </Tarjeta>
    </>
  )
}
