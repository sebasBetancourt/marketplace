import { useState } from 'react'
import { ChartColumn, Gift, Plus } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Insignia } from '@/components/ui/Insignia'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import { useSucursalActual } from '@/features/sucursales/contexto'
import { useReglasBono, type ReglaBono } from '@/features/bonos/api'
import { aplicaA, porcentaje, vence, vigencia } from '@/features/bonos/textos'

const pestanas = [
  { valor: true, texto: 'Activas' },
  { valor: false, texto: 'Inactivas' },
] as const

// Estado que ve la distribuidora: si la regla está dando bonos hoy.
function estado(r: ReglaBono): { texto: string; tono: 'verde' | 'gris' | 'amarillo' } {
  if (!r.activa) return { texto: 'Inactiva', tono: 'gris' }
  if (r.vigente) return { texto: 'Dando bonos', tono: 'verde' }
  const hoy = new Date().toISOString().slice(0, 10)
  if (r.vigente_desde > hoy) return { texto: 'Programada', tono: 'amarillo' }
  return { texto: 'Terminó', tono: 'gris' }
}

export function BonosPage() {
  const usuario = useUsuario()
  const navigate = useNavigate()
  // Usuario de una cuenta: ve sus reglas (sin columna de distribuidora). Crear depende del permiso.
  const esProveedor = usuario.proveedor_id !== null
  const puedeCrear = gestionaEnCuenta(usuario, 'bonos:administrar')
  const { actual, sucursales } = useSucursalActual()
  const conSucursal = esProveedor && actual === null && sucursales.length > 1
  const [activas, setActivas] = useState(true)
  const consulta = useReglasBono(activas)
  const todas = useReglasBono()

  const botonReporte = (
    <Link
      to="/bonos/reporte"
      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm font-medium shadow-xs hover:bg-zinc-50"
    >
      <ChartColumn className="size-4" aria-hidden="true" /> Reporte
    </Link>
  )

  const botonCrear = puedeCrear && (
    <Link
      to="/bonos/nuevo"
      className="inline-flex items-center gap-1.5 rounded-lg bg-tinta px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-tinta-hover"
    >
      <Plus className="size-4" aria-hidden="true" /> Crear regla de bono
    </Link>
  )

  if (todas.data && todas.data.length === 0) {
    return (
      <>
        <PageHeader titulo="Bonos" icono={Gift} />
        <EstadoVacio
          icono={Gift}
          titulo={esProveedor ? 'Premia a las ferreterías que más te compran' : 'Todavía no hay reglas de bono'}
          descripcion={
            esProveedor
              ? 'Crea una regla: por ejemplo, desde 12 unidades de un producto la ferretería gana un 15 % del valor en su billetera, para usarlo en su próximo pedido contigo.'
              : 'Cuando las distribuidoras creen reglas de bono, las verás aquí.'
          }
          accion={botonCrear || undefined}
        />
      </>
    )
  }

  return (
    <>
      <PageHeader
        titulo="Bonos"
        icono={Gift}
        acciones={
          <div className="flex gap-2">
            {botonReporte}
            {botonCrear}
          </div>
        }
      />
      {consulta.isError && (
        <div className="mb-4">
          <Alerta tipo="error">No pudimos cargar las reglas. {consulta.error.message}</Alerta>
        </div>
      )}
      <Tarjeta className="overflow-hidden">
        <nav className="-mb-px flex gap-1 border-b border-zinc-200 px-3 pt-2" aria-label="Filtrar reglas">
          {pestanas.map((p) => (
            <button
              key={p.texto}
              onClick={() => setActivas(p.valor)}
              aria-current={activas === p.valor ? 'page' : undefined}
              className={`shrink-0 rounded-t-md border-b-2 px-3 py-2 text-sm ${
                activas === p.valor ? 'border-tinta font-semibold text-zinc-900' : 'border-transparent text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {p.texto}
            </button>
          ))}
        </nav>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs text-zinc-600">
              <tr>
                <th scope="col" className="min-w-56 px-4 py-2.5 font-medium">Regla</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Desde</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Bono</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Vigencia</th>
                <th scope="col" className="px-4 py-2.5 font-medium">El bono vence</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Estado</th>
                {!esProveedor && <th scope="col" className="px-4 py-2.5 font-medium">Distribuidora</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {consulta.isPending &&
                Array.from({ length: 3 }, (_, i) => (
                  <tr key={i} aria-hidden="true">
                    <td className="px-4 py-3" colSpan={7}>
                      <div className="h-4 w-2/3 animate-pulse rounded bg-zinc-100" />
                    </td>
                  </tr>
                ))}
              {consulta.data?.map((r) => {
                const e = estado(r)
                return (
                  <tr key={r.id} onClick={() => navigate(`/bonos/${r.id}`)} className="cursor-pointer hover:bg-zinc-50">
                    <td className="px-4 py-3">
                      <Link
                        to={`/bonos/${r.id}`}
                        onClick={(ev) => ev.stopPropagation()}
                        className="font-medium text-zinc-900 hover:underline"
                      >
                        {r.nombre}
                      </Link>
                      <p className="text-xs text-zinc-500">
                        {aplicaA(r)}
                        {conSucursal && ` · ${r.sucursal_nombre}`}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">{r.cantidad_minima} und.</td>
                    <td className="px-4 py-3 text-right font-semibold whitespace-nowrap tabular-nums">{porcentaje(r.porcentaje_bp)}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-zinc-600">{vigencia(r.vigente_desde, r.vigente_hasta)}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-zinc-600">{vence(r.vence_dias)}</td>
                    <td className="px-4 py-3">
                      <Insignia tono={e.tono}>{e.texto}</Insignia>
                    </td>
                    {!esProveedor && <td className="px-4 py-3 text-zinc-600">{r.proveedor_nombre}</td>}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {consulta.data && consulta.data.length === 0 && (
          <p className="px-4 py-10 text-center text-sm text-zinc-500">
            {activas ? 'No hay reglas activas.' : 'No hay reglas inactivas.'}
          </p>
        )}
      </Tarjeta>
      <p className="mt-3 text-xs text-zinc-500">
        El bono se calcula sobre el valor sin IVA y entra a la billetera de la ferretería cuando marcas el pedido como
        entregado. Si varias reglas aplican a un producto, gana la más específica (producto, luego categoría, luego todo el
        catálogo).
      </p>
    </>
  )
}
