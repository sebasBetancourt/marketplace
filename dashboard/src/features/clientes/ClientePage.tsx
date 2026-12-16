import { useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, MessageCircle, Phone, UserRound } from 'lucide-react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Insignia } from '@/components/ui/Insignia'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import { BilleteraCliente } from '@/features/bonos/BilleteraCliente'
import { useCliente, useEditarCliente, type ClienteDetalle } from '@/features/clientes/api'
import { CamposCliente } from '@/features/clientes/CamposCliente'
import type { ErroresCliente, ValoresCliente } from '@/features/clientes/valores'
import { EstadoPedidoInsignia } from '@/features/pedidos/EstadoPedidoInsignia'
import { esErrorApi } from '@/lib/api/errores'
import { formatoFechaHora } from '@/lib/fecha'
import { formatoCOP } from '@/lib/formato'

export function ClientePage() {
  const { id } = useParams()
  const consulta = useCliente(Number(id))
  const location = useLocation()
  const navigate = useNavigate()
  // Aviso de la pantalla anterior ("Agregar cliente"); se lee una vez y se limpia
  // del historial para que no reaparezca al recargar.
  const [llegada] = useState(() => location.state as { creado?: boolean; vinculado?: boolean } | null)
  useEffect(() => {
    if (location.state) navigate(location.pathname, { replace: true, state: null })
  }, [location, navigate])

  if (consulta.isError) {
    return (
      <>
        <Volver />
        {esErrorApi(consulta.error, 404) ? (
          <EstadoVacio
            icono={UserRound}
            titulo="No encontramos esta ferretería"
            descripcion="Puede que el enlace esté incompleto o que no sea cliente de tu distribuidora."
          />
        ) : (
          <Alerta tipo="error">No pudimos cargar el cliente. {consulta.error.message}</Alerta>
        )}
      </>
    )
  }
  if (!consulta.data) {
    return (
      <>
        <Volver />
        <div className="h-64 animate-pulse rounded-xl bg-white" aria-label="Cargando cliente" />
      </>
    )
  }
  return <Detalle cliente={consulta.data} llegada={llegada} />
}

function Volver() {
  return (
    <Link to="/clientes" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
      <ArrowLeft className="size-4" aria-hidden="true" /> Clientes
    </Link>
  )
}

function Detalle({ cliente: c, llegada }: { cliente: ClienteDetalle; llegada: { creado?: boolean; vinculado?: boolean } | null }) {
  const usuario = useUsuario()
  const [editando, setEditando] = useState(false)
  const esSuperadmin = usuario.rol === 'superadmin'
  const whatsapp = c.telefono.replace(/\D/g, '')

  return (
    <>
      <Volver />
      <PageHeader
        titulo={c.razon_social}
        icono={UserRound}
        acciones={
          <>
            {c.origen && (
              <Insignia tono={c.origen === 'pedido' ? 'verde' : 'gris'}>
                {c.origen === 'pedido' ? 'Hizo un pedido' : 'Registrado por ti'}
              </Insignia>
            )}
            {esSuperadmin && !editando && (
              <Boton variante="secundario" onClick={() => setEditando(true)}>
                Editar datos
              </Boton>
            )}
          </>
        }
      />

      <div className="mb-4 flex flex-col gap-2 empty:hidden">
        {c.sucursales.length > 1 && (
          <p className="text-sm text-zinc-600">
            Cliente de: <strong className="font-medium text-zinc-900">{c.sucursales.join(', ')}</strong>
          </p>
        )}
        {llegada?.creado && <Alerta tipo="info">Cliente agregado.</Alerta>}
        {llegada?.vinculado && (
          <Alerta tipo="info">
            Esta ferretería ya estaba registrada en S.T.A.R (mismo NIT o teléfono). Quedó en tus clientes con sus datos actuales;
            no se creó otra cuenta.
          </Alerta>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_20rem] lg:items-start">
        <div className="flex min-w-0 flex-col gap-4">
          {editando ? (
            <FormularioEdicion cliente={c} alTerminar={() => setEditando(false)} />
          ) : (
            <Tarjeta className="overflow-hidden">
              <h2 className="border-b border-zinc-200 px-4 py-3 text-sm font-semibold">
                {esSuperadmin ? 'Pedidos' : 'Pedidos contigo'}
              </h2>
              {c.pedidos.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-zinc-500">Todavía no hay pedidos.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-zinc-50 text-xs text-zinc-600">
                      <tr>
                        <th scope="col" className="px-4 py-2.5 font-medium">Pedido</th>
                        <th scope="col" className="px-4 py-2.5 font-medium">Estado</th>
                        <th scope="col" className="px-4 py-2.5 text-right font-medium">Productos</th>
                        <th scope="col" className="px-4 py-2.5 text-right font-medium">Total sin IVA</th>
                        {esSuperadmin && <th scope="col" className="px-4 py-2.5 font-medium">Distribuidora</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {c.pedidos.map((p) => (
                        <tr key={p.id}>
                          <td className="px-4 py-3">
                            <Link to={`/pedidos/${p.id}`} className="font-medium text-zinc-900 hover:underline">
                              #{p.pedido_id}
                            </Link>
                            <p className="text-xs text-zinc-500">
                              {formatoFechaHora(p.creado_en)}
                              {c.sucursales.length > 1 && ` · ${p.sucursal}`}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <EstadoPedidoInsignia estado={p.estado} />
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">{p.productos}</td>
                          <td className="px-4 py-3 text-right tabular-nums">
                            {p.total_sin_iva > 0 ? formatoCOP(p.total_sin_iva) : '—'}
                          </td>
                          {esSuperadmin && <td className="px-4 py-3 text-zinc-600">{p.proveedor}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Tarjeta>
          )}
          <BilleteraCliente clienteId={c.id} puedeAjustar={gestionaEnCuenta(usuario, 'bonos:administrar')} />
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Tarjeta className="p-4 text-sm">
            <h2 className="mb-2 font-semibold">Datos</h2>
            <dl className="flex flex-col gap-1.5">
              {c.nit && (
                <div>
                  <dt className="text-xs text-zinc-500">NIT</dt>
                  <dd>{c.nit}</dd>
                </div>
              )}
              <div>
                <dt className="text-xs text-zinc-500">Dirección</dt>
                <dd>
                  {c.direccion}, {c.ciudad}
                </dd>
              </div>
              {c.email && (
                <div>
                  <dt className="text-xs text-zinc-500">Email</dt>
                  <dd className="truncate">{c.email}</dd>
                </div>
              )}
            </dl>
            <div className="mt-3 flex flex-wrap gap-2">
              <a
                href={`https://wa.me/${whatsapp}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-1.5 font-medium shadow-xs hover:bg-zinc-50"
              >
                <MessageCircle className="size-4" aria-hidden="true" /> WhatsApp
              </a>
              <a
                href={`tel:${c.telefono}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-1.5 font-medium shadow-xs hover:bg-zinc-50"
              >
                <Phone className="size-4" aria-hidden="true" /> {c.telefono}
              </a>
            </div>
          </Tarjeta>
          <Tarjeta className="p-4 text-sm">
            <h2 className="mb-2 font-semibold">Cuenta en la tienda</h2>
            <p>{c.tiene_cuenta ? 'Tiene cuenta: puede hacer pedidos en línea.' : 'No tiene cuenta todavía.'}</p>
            <p className="mt-2 text-xs text-zinc-500">
              {c.acepta_datos_en
                ? `Aceptó el tratamiento de datos el ${formatoFechaHora(c.acepta_datos_en)}`
                : 'Aún no ha aceptado la política de tratamiento de datos (la registraste tú con su autorización).'}
            </p>
            {c.vinculado_en && (
              <p className="mt-1 text-xs text-zinc-500">Es tu cliente desde el {formatoFechaHora(c.vinculado_en)}</p>
            )}
          </Tarjeta>
        </div>
      </div>
    </>
  )
}

function FormularioEdicion({ cliente: c, alTerminar }: { cliente: ClienteDetalle; alTerminar: () => void }) {
  const editar = useEditarCliente(c.id)
  const [v, setV] = useState<ValoresCliente>({
    razon_social: c.razon_social,
    nit: c.nit ?? '',
    ciudad: c.ciudad,
    direccion: c.direccion,
    telefono: c.telefono,
    email: c.email ?? '',
  })
  const [errores, setErrores] = useState<ErroresCliente & { general?: string }>({})

  function enviar(e: FormEvent) {
    e.preventDefault()
    setErrores({})
    editar.mutate(v, {
      onSuccess: alTerminar,
      onError: (err) =>
        setErrores(esErrorApi(err) && err.campo ? { [err.campo]: err.message } : { general: err.message }),
    })
  }

  return (
    <Tarjeta className="p-5">
      <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
        <h2 className="text-sm font-semibold">Editar datos</h2>
        <Alerta tipo="aviso">Estos datos los ven todas las distribuidoras que tienen a esta ferretería como cliente.</Alerta>
        {errores.general && <Alerta tipo="error">{errores.general}</Alerta>}
        <CamposCliente
          valores={v}
          errores={errores}
          cambiar={(campo, valor) => {
            setV((x) => ({ ...x, [campo]: valor }))
            setErrores((x) => ({ ...x, [campo]: undefined }))
          }}
        />
        <div className="flex gap-2">
          <Boton type="submit" cargando={editar.isPending}>
            Guardar cambios
          </Boton>
          <Boton type="button" variante="secundario" onClick={alTerminar}>
            Cancelar
          </Boton>
        </div>
      </form>
    </Tarjeta>
  )
}
