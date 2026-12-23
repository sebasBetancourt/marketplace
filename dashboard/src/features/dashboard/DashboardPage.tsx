import { useQuery } from '@tanstack/react-query'
import { CircleCheck, CircleDashed, House, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { useUsuario } from '@/features/auth/contexto'
import { puede } from '@/features/auth/permisos'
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

      {(inventario.data?.resumen.bajos ?? 0) > 0 && (
        <Link to="/stock?estado=bajo" className="mb-4 block">
          <Tarjeta className="p-4 hover:bg-zinc-50">
            <p className="text-sm font-semibold text-zinc-900">
              {inventario.data!.resumen.bajos}{' '}
              {inventario.data!.resumen.bajos === 1 ? 'producto con stock bajo' : 'productos con stock bajo'}
            </p>
            <p className="text-sm text-zinc-600">Revisa el inventario y registra una entrada o un conteo.</p>
          </Tarjeta>
        </Link>
      )}

      <Tarjeta>
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4">
          <div>
            <h3 className="text-sm font-semibold">Primeros pasos</h3>
            <p className="text-sm text-zinc-500">Deja todo listo para recibir pedidos.</p>
          </div>
          <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-700">
            {hechos} de {pasos.length} listos
          </span>
        </div>
        <ul className="divide-y divide-zinc-100">
          {pasos.map((paso) => (
            <PasoGuia key={paso.titulo} paso={paso} icono={paso.hecho ? CircleCheck : CircleDashed} />
          ))}
        </ul>
      </Tarjeta>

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
          className="shrink-0 rounded-lg bg-tinta px-3 py-1.5 text-xs font-semibold text-white hover:bg-tinta-hover"
        >
          {paso.enlace.texto}
        </Link>
      ) : (
        !paso.hecho && <span className="shrink-0 text-xs text-zinc-400">Disponible pronto</span>
      )}
    </li>
  )
}
