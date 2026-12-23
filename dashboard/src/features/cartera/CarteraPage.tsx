import { useEffect, useState } from 'react'
import { Landmark, Percent, Search, Upload, Wallet } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta, puede } from '@/features/auth/permisos'
import { useResumenCartera, type FiltroCartera, type ResumenCartera } from '@/features/cartera/api'
import { diasVencida, hoyColombia } from '@/features/cartera/textos'
import { formatoCOP } from '@/lib/formato'

const pestanas: { valor: FiltroCartera | undefined; texto: string }[] = [
  { valor: undefined, texto: 'Todos' },
  { valor: 'vencidos', texto: 'Vencidos' },
  { valor: 'saldo_favor', texto: 'Con saldo a favor' },
]

// Cartera: lo que cada ferretería debe, por edades (docs/plan-fase3-cartera.md).
export function CarteraPage() {
  const usuario = useUsuario()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const filtro = pestanas.find((p) => p.valor === params.get('filtro'))?.valor
  const q = params.get('q') ?? ''
  const [texto, setTexto] = useState(q)

  useEffect(() => {
    const t = setTimeout(() => {
      if (texto.trim() === q) return
      setParams((p) => {
        if (texto.trim()) p.set('q', texto.trim())
        else p.delete('q')
        return p
      }, { replace: true })
    }, 300)
    return () => clearTimeout(t)
  }, [texto, q, setParams])

  const consulta = useResumenCartera({ q, filtro })
  const datos = consulta.data
  const hoy = hoyColombia()

  const claseBoton =
    'inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm font-medium text-zinc-800 shadow-xs hover:bg-zinc-50'
  const acciones = (
    <>
      {usuario.proveedor_id !== null && (
        <Link to="/cartera/intereses" className={claseBoton}>
          <Percent className="size-4" aria-hidden="true" /> Intereses de mora
        </Link>
      )}
      {gestionaEnCuenta(usuario, 'cartera:gestionar') && (
        <Link to="/cartera/importar" className={claseBoton}>
          <Upload className="size-4" aria-hidden="true" /> Importar
        </Link>
      )}
      {puede(usuario, 'sucursales:administrar') && (
        <Link to="/cartera/cuentas-bancarias" className={claseBoton}>
          <Landmark className="size-4" aria-hidden="true" /> Cuentas bancarias
        </Link>
      )}
    </>
  )

  if (datos && datos.filas.length === 0 && !q && !filtro) {
    return (
      <>
        <PageHeader titulo="Cartera" icono={Wallet} acciones={acciones} />
        <EstadoVacio
          icono={Wallet}
          titulo="Aquí verás lo que te deben"
          descripcion="Cuando confirmes un pedido a crédito, la deuda aparece aquí con su vencimiento. Desde cada cliente registras sus pagos."
          accion={
            <Link
              to="/pedidos"
              className="inline-flex items-center rounded-lg bg-tinta px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-tinta-hover"
            >
              Ver pedidos
            </Link>
          }
        />
      </>
    )
  }

  return (
    <>
      <PageHeader titulo="Cartera" icono={Wallet} acciones={acciones} />
      {consulta.isError && (
        <div className="mb-4">
          <Alerta tipo="error">No pudimos cargar la cartera. {consulta.error.message}</Alerta>
        </div>
      )}
      {datos && <Resumen totales={datos.totales} />}

      <Tarjeta className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-zinc-200 px-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
          <nav className="-mb-px flex gap-1 overflow-x-auto" aria-label="Filtrar cartera">
            {pestanas.map((p) => {
              const activa = p.valor === filtro
              return (
                <button
                  key={p.texto}
                  onClick={() =>
                    setParams((x) => {
                      if (p.valor) x.set('filtro', p.valor)
                      else x.delete('filtro')
                      return x
                    })
                  }
                  aria-current={activa ? 'page' : undefined}
                  className={`shrink-0 rounded-t-md border-b-2 px-3 py-2 text-sm ${
                    activa ? 'border-tinta font-semibold text-zinc-900' : 'border-transparent text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  {p.texto}
                </button>
              )
            })}
          </nav>
          <label className="mb-2 flex items-center gap-2 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm focus-within:border-marca-texto focus-within:ring-2 focus-within:ring-marca/50 sm:w-72">
            <Search className="size-4 text-zinc-500" aria-hidden="true" />
            <input
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Buscar por nombre o documento"
              aria-label="Buscar en la cartera"
              className="w-full bg-transparent outline-none"
            />
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs text-zinc-600">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">Ferretería</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Por entregar</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Al día</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Vencido</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Saldo</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">A favor</th>
              </tr>
            </thead>
            <tbody className={`divide-y divide-zinc-100 ${consulta.isFetching && !consulta.isPending ? 'opacity-60' : ''}`}>
              {consulta.isPending &&
                Array.from({ length: 4 }, (_, i) => (
                  <tr key={i} aria-hidden="true">
                    <td className="px-4 py-3" colSpan={6}>
                      <div className="h-4 w-2/3 animate-pulse rounded bg-zinc-100" />
                    </td>
                  </tr>
                ))}
              {datos?.filas.map((f) => (
                <tr key={f.cliente_id} onClick={() => navigate(`/cartera/clientes/${f.cliente_id}`)} className="cursor-pointer hover:bg-zinc-50">
                  <td className="px-4 py-3">
                    <Link
                      to={`/cartera/clientes/${f.cliente_id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="font-medium text-zinc-900 hover:underline"
                    >
                      {f.razon_social}
                    </Link>
                    {f.documento && <p className="text-xs text-zinc-500">{f.documento}</p>}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-zinc-600">{monto(f.edades.por_entregar)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{monto(f.edades.al_dia)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {f.vencido > 0 ? (
                      <>
                        <span className="font-semibold text-red-700">{formatoCOP(f.vencido)}</span>
                        {f.vencida_desde && (
                          <span className="block text-xs text-zinc-500">hace {diasVencida(f.vencida_desde, hoy)} días</span>
                        )}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">{monto(f.saldo)}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-green-800">{monto(f.saldo_favor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {datos && datos.filas.length === 0 && (
          <p className="px-4 py-10 text-center text-sm text-zinc-500">Ningún cliente coincide con la búsqueda o la pestaña.</p>
        )}
      </Tarjeta>
    </>
  )
}

function monto(v: number) {
  return v > 0 ? formatoCOP(v) : '—'
}

function Resumen({ totales: t }: { totales: ResumenCartera['totales'] }) {
  const edades = [
    { texto: '1–30 días', valor: t.d1_30 },
    { texto: '31–60', valor: t.d31_60 },
    { texto: '61–90', valor: t.d61_90 },
    { texto: 'Más de 90', valor: t.mas_90 },
  ]
  return (
    <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Dato titulo="Por cobrar" valor={t.saldo} pie={t.por_entregar > 0 ? `${formatoCOP(t.por_entregar)} por entregar` : undefined} />
      <Tarjeta className="p-4">
        <p className="text-xs text-zinc-500">Vencido</p>
        <p className={`text-lg font-semibold tabular-nums ${t.vencido > 0 ? 'text-red-700' : ''}`}>{formatoCOP(t.vencido)}</p>
        {t.vencido > 0 && (
          <ul className="mt-1 flex flex-wrap gap-x-3 text-xs text-zinc-600">
            {edades
              .filter((e) => e.valor > 0)
              .map((e) => (
                <li key={e.texto}>
                  {e.texto}: <span className="tabular-nums">{formatoCOP(e.valor)}</span>
                </li>
              ))}
          </ul>
        )}
      </Tarjeta>
      <Dato titulo="Recaudado este mes" valor={t.recaudado_mes} />
      <Dato titulo="Saldo a favor de clientes" valor={t.saldo_favor} />
    </div>
  )
}

function Dato({ titulo, valor, pie }: { titulo: string; valor: number; pie?: string }) {
  return (
    <Tarjeta className="p-4">
      <p className="text-xs text-zinc-500">{titulo}</p>
      <p className="text-lg font-semibold tabular-nums">{formatoCOP(valor)}</p>
      {pie && <p className="mt-1 text-xs text-zinc-600">{pie}</p>}
    </Tarjeta>
  )
}
