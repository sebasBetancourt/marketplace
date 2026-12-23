import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CircleCheck, CircleDashed, Clock, House, Inbox, ListChecks, PieChart, TrendingUp, Wallet, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router'
import { Medidor, Metrica } from '@/components/Metrica'
import { PageHeader } from '@/components/PageHeader'
import { EncabezadoTarjeta, Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { claseBoton } from '@/components/ui/claseBoton'
import { useUsuario } from '@/features/auth/contexto'
import { puede } from '@/features/auth/permisos'
import { useResumenCartera } from '@/features/cartera/api'
import { useInforme, useInformesDisponibles } from '@/features/informes/api'
import { rangos } from '@/features/informes/textos'
import { useBandeja } from '@/features/pedidos/api'
import { formatoCOP } from '@/lib/formato'
import { useProductos } from '@/features/productos/api'
import { useInventario } from '@/features/stock/api'
import { api } from '@/lib/api/client'
import { llamar } from '@/lib/api/errores'

type Paso = {
  titulo: string
  descripcion: string
  hecho: boolean
  enlace?: { texto: string; a: string }
}

export function DashboardPage() {
  const usuario = useUsuario()
  const esProveedor = usuario.rol === 'proveedor'
  // Solo se consulta lo que la sesión puede ver (con perfil, lo de su perfil).
  const veCatalogo = puede(usuario, 'productos:ver') || puede(usuario, 'productos:editar')
  // Solo para saber si el catálogo ya tiene algo (paso "Sube tu catálogo").
  const productos = useProductos({ pagina: 1 }, { habilitado: veCatalogo && usuario.rol !== 'operador_pedidos' })
  const inventario = useInventario({ pagina: 1 }, { habilitado: puede(usuario, 'stock:ver') })
  const conProductos = (productos.data?.total ?? 0) > 0
  const estado = useQuery({
    queryKey: ['health', 'ready'],
    queryFn: () => llamar(api.GET('/health/ready')),
  })

  // Guía de primeros pasos. Solo se marcan como hechos los pasos que se pueden comprobar.
  const pasos: Paso[] = [
    {
      titulo: 'Protege tu cuenta con verificación en dos pasos',
      descripcion: 'Además de la contraseña, te pediremos un código de tu celular al ingresar.',
      hecho: usuario.dos_pasos,
      enlace: usuario.dos_pasos ? undefined : { texto: 'Activar', a: '/seguridad' },
    },
  ]
  if (usuario.rol !== 'operador_pedidos') {
    pasos.push(
      {
        titulo: esProveedor ? 'Sube tu catálogo de productos' : 'Revisa los catálogos de las distribuidoras',
        descripcion: esProveedor
          ? 'Con precios e IVA, para que las ferreterías puedan pedir desde la tienda.'
          : 'Bloquea lo que incumpla las reglas de la tienda.',
        hecho: conProductos,
        enlace: conProductos ? undefined : { texto: esProveedor ? 'Agregar' : 'Ver', a: esProveedor ? '/productos/nuevo' : '/productos' },
      },
      {
        titulo: 'Invita a tu equipo',
        descripcion: 'Crea cuentas para quienes te ayudan con los pedidos.',
        hecho: false,
        enlace: { texto: 'Agregar', a: '/usuarios/nuevo' },
      },
    )
  }
  const hechos = pasos.filter((p) => p.hecho).length

  return (
    <>
      <PageHeader titulo="Inicio" icono={House} />
      <h2 className="mb-4 text-xl font-semibold">Hola, {usuario.nombre.split(' ')[0]}</h2>

      <div className="flex flex-col gap-4">
        <Resumen />

        {(inventario.data?.resumen.bajos ?? 0) > 0 && (
          <Alerta tipo="aviso">
            {inventario.data!.resumen.bajos === 1 ? 'Un producto tiene' : `${inventario.data!.resumen.bajos} productos tienen`} el stock por
            debajo del mínimo. <Link to="/stock?estado=bajo">Revisar inventario</Link>
          </Alerta>
        )}

        <Tarjeta>
          <EncabezadoTarjeta
            icono={ListChecks}
            titulo="Primeros pasos"
            detalle={
              <span className="rounded-full bg-zinc-100 px-2.5 py-1 font-medium text-zinc-700">
                {hechos} de {pasos.length} listos
              </span>
            }
          />
          <ul className="divide-y divide-zinc-100">
            {pasos.map((paso) => (
              <PasoGuia key={paso.titulo} paso={paso} icono={paso.hecho ? CircleCheck : CircleDashed} />
            ))}
          </ul>
        </Tarjeta>
      </div>

      <p className="mt-4 flex items-center gap-2 text-xs text-zinc-500" role="status">
        <span
          className={`size-2 rounded-full ${estado.isSuccess ? 'bg-green-600' : estado.isError ? 'bg-red-600' : 'bg-zinc-400'}`}
          aria-hidden="true"
        />
        {estado.isPending && 'Comprobando la conexión con el servidor…'}
        {estado.isSuccess && 'Conectado al servidor'}
        {estado.isError && 'Sin conexión con el servidor. Algunos datos pueden no estar al día.'}
      </p>
    </>
  )
}

// Las cifras del día a día, cada una según lo que la sesión puede ver: pedidos
// por atender, ventas del mes (con su gráfica por día) y la cartera.
function Resumen() {
  const usuario = useUsuario()
  const enCuenta = usuario.proveedor_id !== null
  const vePedidos = puede(usuario, 'pedidos:ver')
  const veCartera = enCuenta && puede(usuario, 'cartera:ver')
  const disponibles = useInformesDisponibles()
  const veVentas = enCuenta && puede(usuario, 'informes:ver') && !!disponibles.data?.items.some((i) => i.clave === 'ventas')
  const mes = rangos()[0]
  const bandeja = useBandeja({ estado: 'pendiente', pagina: 1 }, { habilitado: vePedidos })
  const ventas = useInforme('ventas', { desde: mes.desde, hasta: mes.hasta, agrupar: 'dia' }, { habilitado: veVentas })
  const cartera = useResumenCartera({}, { habilitado: veCartera })
  const [sinBanner, setSinBanner] = useState(false)

  const pendientes = bandeja.data?.por_estado?.pendiente ?? 0
  const negociando = bandeja.data?.por_estado?.en_negociacion ?? 0
  const tablaVentas = ventas.data?.tablas[0]
  const totalVentas = Number(tablaVentas?.totales?.total ?? 0)
  const serieVentas = tablaVentas?.filas.map((f) => Number(f.total) || 0)
  const t = cartera.data?.totales

  if (!vePedidos && !veVentas && !veCartera) return null
  return (
    <>
      {vePedidos && pendientes > 0 && !sinBanner && (
        <Alerta tipo="info" onCerrar={() => setSinBanner(true)}>
          {pendientes === 1 ? 'Un pedido espera' : `${pendientes} pedidos esperan`} tu respuesta.{' '}
          <Link to="/pedidos?estado=pendiente">Ver pedidos</Link>
        </Alerta>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {vePedidos && (
          <Metrica
            icono={Inbox}
            titulo="Pedidos por atender"
            valor={(pendientes + negociando).toLocaleString('es-CO')}
            pie={negociando > 0 ? `${pendientes} nuevos y ${negociando} en negociación` : 'Nuevos, sin responder'}
            a="/pedidos?estado=pendiente"
            cargando={bandeja.isPending}
          />
        )}
        {veVentas && (
          <Metrica
            icono={TrendingUp}
            titulo="Ventas de este mes"
            valor={formatoCOP(totalVentas)}
            pie="Con IVA, lo vendido (no solo lo facturado)"
            serie={serieVentas}
            tono="marca"
            a="/informes/ventas"
            cargando={ventas.isPending}
          />
        )}
        {veCartera && (
          <Metrica
            icono={Wallet}
            titulo="Por cobrar"
            valor={formatoCOP(t?.saldo ?? 0)}
            pie={t && t.recaudado_mes > 0 ? `${formatoCOP(t.recaudado_mes)} recaudados este mes` : undefined}
            a="/cartera"
            cargando={cartera.isPending}
          />
        )}
      </div>
      {veCartera && t && t.saldo > 0 && (
        <div className="grid gap-3 lg:grid-cols-2">
          <Tarjeta>
            <EncabezadoTarjeta icono={PieChart} titulo="Vencido sobre lo que te deben" acciones={<Link to="/cartera?filtro=vencidos" className={claseBoton('texto', 'slim')}>Ver vencidos</Link>} />
            <div className="flex items-center gap-5 p-4">
              <Medidor parte={t.vencido} total={t.saldo} centro={`${Math.round((t.vencido / t.saldo) * 100)} %`} pie="vencido" />
              <dl className="flex flex-col gap-2 text-sm">
                <div>
                  <dt className="text-xs text-zinc-500">Vencido</dt>
                  <dd className="font-titulo text-lg font-bold tabular-nums text-marca">{formatoCOP(t.vencido)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-zinc-500">Total por cobrar</dt>
                  <dd className="tabular-nums">{formatoCOP(t.saldo)}</dd>
                </div>
              </dl>
            </div>
          </Tarjeta>
          <Tarjeta>
            <EncabezadoTarjeta icono={Clock} titulo="Vencido por edades" />
            <ul className="flex flex-col gap-3 p-4 text-sm">
              {[
                { texto: '1 a 30 días', valor: t.d1_30 },
                { texto: '31 a 60 días', valor: t.d31_60 },
                { texto: '61 a 90 días', valor: t.d61_90 },
                { texto: 'Más de 90 días', valor: t.mas_90 },
              ].map((e) => (
                <li key={e.texto}>
                  <div className="mb-1 flex justify-between">
                    <span className="text-zinc-700">{e.texto}</span>
                    <span className="tabular-nums">{formatoCOP(e.valor)}</span>
                  </div>
                  <progress
                    value={e.valor}
                    max={Math.max(t.vencido, 1)}
                    aria-label={e.texto}
                    className="h-1.5 w-full appearance-none overflow-hidden rounded-full [&::-moz-progress-bar]:bg-marca [&::-webkit-progress-bar]:bg-zinc-100 [&::-webkit-progress-value]:bg-marca"
                  />
                </li>
              ))}
            </ul>
          </Tarjeta>
        </div>
      )}
    </>
  )
}

function PasoGuia({ paso, icono: Icono }: { paso: Paso; icono: LucideIcon }) {
  return (
    <li className="flex items-start gap-3 px-5 py-4">
      <Icono
        className={`mt-0.5 size-5 shrink-0 ${paso.hecho ? 'text-green-600' : 'text-zinc-400'}`}
        aria-label={paso.hecho ? 'Listo' : 'Pendiente'}
      />
      <div className="flex-1">
        <p className={`text-sm font-medium ${paso.hecho ? 'text-zinc-500 line-through' : ''}`}>{paso.titulo}</p>
        <p className="text-sm text-zinc-500">{paso.descripcion}</p>
      </div>
      {paso.enlace ? (
        <Link
          to={paso.enlace.a}
          className={`${claseBoton('secundario', 'slim')} shrink-0`}
        >
          {paso.enlace.texto}
        </Link>
      ) : (
        !paso.hecho && <span className="shrink-0 text-xs text-zinc-400">Disponible pronto</span>
      )}
    </li>
  )
}
