import { Plus, SlidersHorizontal, Upload, UserRound } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { BarraFiltros } from '@/components/filtros/BarraFiltros'
import { Desplegable } from '@/components/filtros/Desplegable'
import { Casillas, QuitarFiltro } from '@/components/filtros/Opciones'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Insignia } from '@/components/ui/Insignia'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import { POR_PAGINA, useClientes, type ClienteFila, type FiltroCliente, type OrigenCliente } from '@/features/clientes/api'
import { resumenCondicion } from '@/features/clientes/documento'
import { formatoFechaHora, haceCuanto } from '@/lib/fecha'
import { useFiltrosUrl } from '@/lib/useFiltrosUrl'
import { claseBoton } from '@/components/ui/claseBoton'
import { Paginacion } from '@/components/ui/Paginacion'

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
  const f = useFiltrosUrl()
  // Usuario de una cuenta (dueño o equipo): ve sus clientes con el origen; agregar depende del permiso.
  const esProveedor = usuario.proveedor_id !== null
  const puedeAgregar = gestionaEnCuenta(usuario, 'clientes:administrar')

  const origen = (f.valor('origen') as OrigenCliente) || undefined
  const condiciones = f
    .valor('condicion')
    .split(',')
    .filter((c): c is FiltroCliente => filtros.some((x) => x.valor === c))
  const consulta = useClientes({ q: f.q, origen, condiciones, pagina: f.pagina })
  const datos = consulta.data
  const ponerCondiciones = (v: string[]) => f.poner({ condicion: v.join(',') })

  const botonAgregar = puedeAgregar && (
    <>
      <Link to="/clientes/importar" className={claseBoton('secundario')}>
        <Upload className="size-4" aria-hidden="true" /> Importar
      </Link>
      <Link to="/clientes/nuevo" className={claseBoton('primario')}>
        <Plus className="size-4" aria-hidden="true" /> Agregar cliente
      </Link>
    </>
  )

  if (datos && datos.total === 0 && !f.q && !origen && condiciones.length === 0 && f.pagina === 1) {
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

  const activos = [
    ...condiciones.map((c) => ({
      clave: c,
      texto: filtros.find((x) => x.valor === c)!.texto,
      onQuitar: () => ponerCondiciones(condiciones.filter((x) => x !== c)),
    })),
    ...(f.q ? [{ clave: 'q', texto: `“${f.q}”`, onQuitar: () => f.setTexto('') }] : []),
  ]

  return (
    <>
      <PageHeader titulo="Clientes" icono={UserRound} acciones={botonAgregar} />

      {consulta.isError && (
        <div className="mb-4">
          <Alerta tipo="error">No pudimos cargar los clientes. {consulta.error.message}</Alerta>
        </div>
      )}

      <Tarjeta>
        {esProveedor && (
          <nav className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-zinc-100 px-3 pt-2 [scrollbar-width:none]" aria-label="Filtrar por origen">
            {pestanas.map((p) => {
              const activa = p.valor === origen
              return (
                <button
                  key={p.texto}
                  onClick={() => f.poner({ origen: p.valor })}
                  aria-current={activa ? 'page' : undefined}
                  className={`-mb-px shrink-0 rounded-t-md border-b-2 px-3 py-2 text-sm ${
                    activa ? 'border-tinta font-semibold text-zinc-900' : 'border-transparent text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  {p.texto}
                </button>
              )
            })}
          </nav>
        )}

        <BarraFiltros
          texto={f.texto}
          onTexto={f.setTexto}
          placeholder="Buscar por nombre, documento o ciudad"
          filtros={
            <Desplegable
              etiqueta="Condición"
              resumen={condiciones.length === 0 ? undefined : condiciones.length === 1 ? filtros.find((x) => x.valor === condiciones[0])!.texto : `${condiciones.length} elegidas`}
              icono={<SlidersHorizontal className="size-4 text-zinc-500" aria-hidden="true" />}
              alinear="derecha"
            >
              <Casillas titulo="Mostrar solo" opciones={filtros} valores={condiciones} onCambiar={ponerCondiciones} />
              <QuitarFiltro visible={condiciones.length > 0} onQuitar={() => ponerCondiciones([])} />
            </Desplegable>
          }
          activos={activos}
          onLimpiar={() => f.limpiar(['origen'])}
        />

        <div className={`overflow-x-auto ${datos && datos.total === 0 ? 'hidden' : ''}`}>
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
            <p className="text-sm font-semibold text-zinc-900">Ningún cliente coincide</p>
            <p className="mt-1 text-sm text-zinc-600">Prueba con otra palabra, otra pestaña o quita alguna condición.</p>
            <button type="button" onClick={() => f.limpiar()} className={`${claseBoton('secundario')} mt-3`}>
              Ver todos los clientes
            </button>
          </div>
        )}

        {datos && <Paginacion pagina={f.pagina} porPagina={POR_PAGINA} total={datos.total} onCambiar={f.irAPagina} />}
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
        {c.ultimo_pedido_en ? <span title={formatoFechaHora(c.ultimo_pedido_en)}>{haceCuanto(c.ultimo_pedido_en)}</span> : '—'}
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
