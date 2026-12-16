import { useState } from 'react'
import { ArrowLeft, ChartColumn } from 'lucide-react'
import { Link } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { useUsuario } from '@/features/auth/contexto'
import { useReporteBonos } from '@/features/bonos/api'
import { useSucursalActual } from '@/features/sucursales/contexto'
import { formatoCOP } from '@/lib/formato'

// Fechas AAAA-MM-DD en hora de Colombia.
const enColombia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' })
function hoy() {
  return enColombia.format(new Date())
}
function haceDias(n: number) {
  return enColombia.format(new Date(Date.now() - n * 86_400_000))
}

const periodos = [
  { id: 'mes', texto: 'Este mes', rango: () => [hoy().slice(0, 8) + '01', hoy()] },
  { id: '30', texto: 'Últimos 30 días', rango: () => [haceDias(29), hoy()] },
  { id: '90', texto: 'Últimos 90 días', rango: () => [haceDias(89), hoy()] },
  { id: 'anio', texto: 'Este año', rango: () => [hoy().slice(0, 5) + '01-01', hoy()] },
] as const

const fechaCorta = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', timeZone: 'America/Bogota' })

// Reporte de bonos: cuánto se entregó, se usó y venció, y cuánto se debe hoy.
export function ReporteBonosPage() {
  const usuario = useUsuario()
  const { actual, sucursales } = useSucursalActual()
  const conSucursal = usuario.proveedor_id !== null && actual === null && sucursales.length > 1
  const [periodo, setPeriodo] = useState<(typeof periodos)[number]['id']>('mes')
  const [desde, hasta] = periodos.find((p) => p.id === periodo)!.rango()
  const consulta = useReporteBonos(desde, hasta)
  const r = consulta.data

  return (
    <>
      <Link to="/bonos" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
        <ArrowLeft className="size-4" aria-hidden="true" /> Bonos
      </Link>
      <PageHeader titulo="Reporte de bonos" icono={ChartColumn} />

      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Periodo">
        {periodos.map((p) => (
          <button
            key={p.id}
            onClick={() => setPeriodo(p.id)}
            aria-pressed={periodo === p.id}
            className={`rounded-full border px-3 py-1 text-sm ${
              periodo === p.id ? 'border-tinta bg-tinta text-white' : 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50'
            }`}
          >
            {p.texto}
          </button>
        ))}
      </div>

      {consulta.isError && <Alerta tipo="error">No pudimos cargar el reporte. {consulta.error.message}</Alerta>}

      <h2 className="mb-2 text-sm font-semibold text-zinc-700">Hoy</h2>
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Cifra titulo="Saldo de tus clientes" valor={r?.saldo} ayuda={r ? `${r.clientes_con_saldo} con saldo. Es lo que les debes en bonos.` : undefined} destacada />
        <Cifra titulo="Vence en 15 días" valor={r?.por_vencer} ayuda="Recuérdales que lo usen." />
        <Cifra titulo="Reservado en pedidos" valor={r?.reservado} ayuda="Se descuenta cuando confirmes esos pedidos." />
      </div>

      <h2 className="mb-2 text-sm font-semibold text-zinc-700">En el periodo</h2>
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Cifra titulo="Bonos entregados" valor={r?.emitido} ayuda={r ? `${r.bonos} ${r.bonos === 1 ? 'bono' : 'bonos'} al entregar pedidos` : undefined} />
        <Cifra titulo="Usado en pedidos" valor={r?.usado} ayuda="Descontado o reservado, menos lo devuelto." />
        <Cifra titulo="Vencido" valor={r?.vencido} ayuda="Bonos que no se usaron a tiempo." />
        <Cifra titulo="Ajustes manuales" valor={r?.ajustes} ayuda="Suma de lo agregado y lo restado a mano." conSigno />
      </div>

      <Tarjeta className="overflow-hidden">
        <h2 className="border-b border-zinc-200 px-4 py-3 text-sm font-semibold">Clientes con más saldo</h2>
        {r && r.clientes.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-zinc-500">Ningún cliente tiene saldo de bonos hoy.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-50 text-xs text-zinc-600">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-medium">Ferretería</th>
                  {usuario.proveedor_id === null && <th scope="col" className="px-4 py-2.5 font-medium">Distribuidora</th>}
                  {conSucursal && <th scope="col" className="px-4 py-2.5 font-medium">Sucursal</th>}
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">Saldo</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Próximo vencimiento</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {r?.clientes.map((c) => (
                  <tr key={`${c.id}-${c.sucursal_nombre}`}>
                    <td className="px-4 py-3">
                      <Link to={`/clientes/${c.id}`} className="font-medium text-zinc-900 hover:underline">
                        {c.razon_social}
                      </Link>
                    </td>
                    {usuario.proveedor_id === null && <td className="px-4 py-3 text-zinc-600">{c.proveedor_nombre}</td>}
                    {conSucursal && <td className="px-4 py-3 text-zinc-600">{c.sucursal_nombre}</td>}
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatoCOP(c.saldo)}</td>
                    <td className="px-4 py-3 text-zinc-600">
                      {c.proximo_vencimiento ? fechaCorta.format(new Date(c.proximo_vencimiento)) : 'No vence'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Tarjeta>
      <p className="mt-3 text-xs text-zinc-500">
        Los bonos vencidos se registran solos cada hora. Fechas en hora de Colombia.
      </p>
    </>
  )
}

function Cifra({
  titulo,
  valor,
  ayuda,
  destacada,
  conSigno,
}: {
  titulo: string
  valor: number | undefined
  ayuda?: string
  destacada?: boolean
  conSigno?: boolean
}) {
  return (
    <Tarjeta className={`p-4 ${destacada ? 'ring-2 ring-marca' : ''}`}>
      <p className="text-xs text-zinc-600">{titulo}</p>
      {valor === undefined ? (
        <div className="mt-1 h-7 w-24 animate-pulse rounded bg-zinc-100" aria-label="Cargando" />
      ) : (
        <p className="mt-1 text-2xl font-semibold tabular-nums">
          {conSigno && valor > 0 ? '+' : valor < 0 ? '−' : ''}
          {formatoCOP(Math.abs(valor))}
        </p>
      )}
      {ayuda && <p className="mt-1 text-xs text-zinc-500">{ayuda}</p>}
    </Tarjeta>
  )
}
