import { useEffect, useState } from 'react'
import { Plus, Search, Upload, UserRound } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Insignia } from '@/components/ui/Insignia'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import { POR_PAGINA, useClientes, type ClienteFila, type FiltroCliente, type OrigenCliente } from '@/features/clientes/api'
import { resumenCondicion } from '@/features/clientes/documento'
import { formatoFechaHora } from '@/lib/fecha'

const pestanas: { valor: OrigenCliente | undefined; texto: string }[] = [
  { valor: undefined, texto: 'Todos' },
  { valor: 'pedido', texto: 'Me hicieron pedidos' },
  { valor: 'manual', texto: 'Registrados por mí' },
]

const filtros: { valor: FiltroCliente; texto: string }[] = [
  { valor: 'credito', texto: 'A crédito' },
  { valor: 'bloqueado', texto: 'Bloqueados' },
  { valor: 'fiscal', texto: 'Faltan datos para facturar' },
]

export function ClientesPage() {
  const usuario = useUsuario()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  // Usuario de una cuenta (dueño o equipo): ve sus clientes con el origen; agregar depende del permiso.
  const esProveedor = usuario.proveedor_id !== null
  const puedeAgregar = gestionaEnCuenta(usuario, 'clientes:administrar')

  const origen = (params.get('origen') as OrigenCliente | null) ?? undefined
  const q = params.get('q') ?? ''
  const filtro = filtros.find((f) => f.valor === params.get('filtro'))?.valor
  const pagina = Math.max(1, Number(params.get('pagina')) || 1)

  const [texto, setTexto] = useState(q)
  useEffect(() => {
    const t = setTimeout(() => {
      if (texto.trim() === q) return
      setParams((p) => {
        if (texto.trim()) p.set('q', texto.trim())
        else p.delete('q')
        p.delete('pagina')
        return p
      }, { replace: true })
    }, 300)
    return () => clearTimeout(t)
  }, [texto, q, setParams])

  const consulta = useClientes({ q, origen, filtro, pagina })
  const datos = consulta.data

  function cambiarOrigen(o: OrigenCliente | undefined) {
    setParams((p) => {
      if (o) p.set('origen', o)
      else p.delete('origen')
      p.delete('pagina')
      return p
    })
  }

  function cambiarFiltro(f: FiltroCliente | undefined) {
    setParams((p) => {
      if (f) p.set('filtro', f)
      else p.delete('filtro')
      p.delete('pagina')
      return p
    })
  }

  function irAPagina(n: number) {
    setParams((p) => {
      p.set('pagina', String(n))
      return p
    })
  }

  const botonAgregar = puedeAgregar && (
    <>
      <Link
        to="/clientes/importar"
        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm font-medium text-zinc-800 shadow-xs hover:bg-zinc-50"
      >
        <Upload className="size-4" aria-hidden="true" /> Importar
      </Link>
      <Link
      to="/clientes/nuevo"
      className="inline-flex items-center gap-1.5 rounded-lg bg-tinta px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-tinta-hover"
    >
        <Plus className="size-4" aria-hidden="true" /> Agregar cliente
      </Link>
    </>
  )

  if (datos && datos.total === 0 && !q && !origen && !filtro && pagina === 1) {
    return (
      <>
        <PageHeader titulo="Clientes" icono={UserRound} />
        <EstadoVacio
          icono={UserRound}
          titulo={esProveedor ? 'Aquí verás a tus ferreterías' : 'Todavía no hay ferreterías'}
          descripcion={
            esProveedor
              ? 'Cada ferretería que te envíe un pedido aparece aquí sola. También puedes registrar a las que ya te compran por fuera.'
              : 'Cuando las ferreterías se registren en la tienda, las verás aquí.'
          }
          accion={botonAgregar || undefined}
        />
      </>
    )
  }

  const desde = datos ? (datos.pagina - 1) * datos.por_pagina + 1 : 0
  const hasta = datos ? Math.min(datos.pagina * datos.por_pagina, datos.total) : 0
  const totalPaginas = datos ? Math.max(1, Math.ceil(datos.total / POR_PAGINA)) : 1

  return (
    <>
      <PageHeader titulo="Clientes" icono={UserRound} acciones={botonAgregar} />

      {consulta.isError && (
        <div className="mb-4">
          <Alerta tipo="error">No pudimos cargar los clientes. {consulta.error.message}</Alerta>
        </div>
      )}

      <Tarjeta className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-zinc-200 px-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
          {esProveedor ? (
            <nav className="-mb-px flex gap-1 overflow-x-auto" aria-label="Filtrar por origen">
              {pestanas.map((p) => {
                const activa = p.valor === origen
                return (
                  <button
                    key={p.texto}
                    onClick={() => cambiarOrigen(p.valor)}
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
          ) : (
            <span className="px-1 py-2 text-sm font-semibold">Todas las ferreterías</span>
          )}
          <label className="mb-2 flex items-center gap-2 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm focus-within:border-marca-texto focus-within:ring-2 focus-within:ring-marca/50 sm:w-72">
            <Search className="size-4 text-zinc-500" aria-hidden="true" />
            <input
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Buscar por nombre, documento o ciudad"
              aria-label="Buscar clientes"
              className="w-full bg-transparent outline-none"
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-2 border-b border-zinc-200 px-3 py-2" role="group" aria-label="Filtrar por condiciones">
          {filtros.map((f) => {
            const activo = f.valor === filtro
            return (
              <button
                key={f.valor}
                onClick={() => cambiarFiltro(activo ? undefined : f.valor)}
                aria-pressed={activo}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${
                  activo ? 'border-tinta bg-tinta text-white' : 'border-zinc-300 text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                {f.texto}
              </button>
            )
          })}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs text-zinc-600">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">Ferretería</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Teléfono</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Pedidos</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Último pedido</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Condiciones</th>
                {esProveedor && <th scope="col" className="px-4 py-2.5 font-medium">Origen</th>}
              </tr>
            </thead>
            <tbody className={`divide-y divide-zinc-100 ${consulta.isFetching && !consulta.isPending ? 'opacity-60' : ''}`}>
              {consulta.isPending &&
                Array.from({ length: 5 }, (_, i) => (
                  <tr key={i} aria-hidden="true">
                    <td className="px-4 py-3" colSpan={esProveedor ? 6 : 5}>
                      <div className="h-4 w-2/3 animate-pulse rounded bg-zinc-100" />
                    </td>
                  </tr>
                ))}
              {datos?.items.map((c) => (
                <Fila key={c.id} cliente={c} conOrigen={esProveedor} onAbrir={() => navigate(`/clientes/${c.id}`)} />
              ))}
            </tbody>
          </table>
        </div>

        {datos && datos.total === 0 && (
          <div className="px-4 py-12 text-center">
            <p className="text-sm font-medium">Ningún cliente coincide con la búsqueda</p>
            <p className="mt-1 text-sm text-zinc-500">Prueba con otra palabra o revisa la pestaña y el filtro seleccionados.</p>
            <button
              onClick={() => {
                setTexto('')
                setParams(new URLSearchParams())
              }}
              className="mt-3 text-sm font-medium text-marca-texto hover:underline"
            >
              Quitar filtros
            </button>
          </div>
        )}

        {datos && datos.total > 0 && (
          <div className="flex items-center justify-between border-t border-zinc-200 px-4 py-2.5 text-sm text-zinc-600">
            <span>
              {desde}–{hasta} de {datos.total}
            </span>
            <div className="flex gap-2">
              <button
                onClick={() => irAPagina(pagina - 1)}
                disabled={pagina <= 1}
                className="rounded-md border border-zinc-300 px-2.5 py-1 hover:bg-zinc-50 disabled:opacity-40"
              >
                Anterior
              </button>
              <button
                onClick={() => irAPagina(pagina + 1)}
                disabled={pagina >= totalPaginas}
                className="rounded-md border border-zinc-300 px-2.5 py-1 hover:bg-zinc-50 disabled:opacity-40"
              >
                Siguiente
              </button>
            </div>
          </div>
        )}
      </Tarjeta>
    </>
  )
}

function Fila({ cliente: c, conOrigen, onAbrir }: { cliente: ClienteFila; conOrigen: boolean; onAbrir: () => void }) {
  return (
    <tr onClick={onAbrir} className="cursor-pointer hover:bg-zinc-50">
      <td className="px-4 py-3">
        <Link to={`/clientes/${c.id}`} onClick={(e) => e.stopPropagation()} className="font-medium text-zinc-900 hover:underline">
          {c.razon_social}
        </Link>
        <p className="text-xs text-zinc-500">
          {c.ciudad}
          {c.nit && ` · ${c.nit}`}
          {c.sucursales.length > 1 && ` · ${c.sucursales.join(', ')}`}
        </p>
      </td>
      <td className="px-4 py-3 whitespace-nowrap tabular-nums text-zinc-700">{c.telefono}</td>
      <td className="px-4 py-3 text-right tabular-nums">{c.pedidos}</td>
      <td className="px-4 py-3 whitespace-nowrap text-zinc-600">
        {c.ultimo_pedido_en ? formatoFechaHora(c.ultimo_pedido_en) : '—'}
      </td>
      <td className="px-4 py-3">
        <div className="flex flex-wrap gap-1">
          {c.forma_pago === 'credito' && <Insignia tono="gris">{resumenCondicion(c)}</Insignia>}
          {c.bloqueado && <Insignia tono="rojo">Bloqueado</Insignia>}
          {!c.fiscal_completo && <Insignia tono="amarillo">Faltan datos</Insignia>}
        </div>
      </td>
      {conOrigen && (
        <td className="px-4 py-3">
          <Insignia tono={c.origen === 'pedido' ? 'verde' : 'gris'}>
            {c.origen === 'pedido' ? 'Hizo un pedido' : 'Registrado por ti'}
          </Insignia>
        </td>
      )}
    </tr>
  )
}
