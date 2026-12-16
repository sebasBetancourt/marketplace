import { useState, type FormEvent } from 'react'
import { ArrowLeft, UserRound } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { useCrearCliente } from '@/features/clientes/api'
import { CampoSucursal } from '@/features/sucursales/CampoSucursal'
import { sucursalPorDefecto, useSucursalActual } from '@/features/sucursales/contexto'
import { CamposCliente } from '@/features/clientes/CamposCliente'
import { clienteVacio, type ErroresCliente, type ValoresCliente } from '@/features/clientes/valores'
import { esErrorApi } from '@/lib/api/errores'
import { generarTemporal } from '@/lib/password'

type ValoresCuenta = { nombre: string; email: string; celular: string; password_temporal: string }
const cuentaVacia: ValoresCuenta = { nombre: '', email: '', celular: '', password_temporal: '' }

export function NuevoClientePage() {
  const navigate = useNavigate()
  const crear = useCrearCliente()
  const [v, setV] = useState<ValoresCliente>(clienteVacio)
  const [conCuenta, setConCuenta] = useState(false)
  const [cuenta, setCuenta] = useState<ValoresCuenta>(cuentaVacia)
  const [autorizado, setAutorizado] = useState(false)
  const sucursal = useSucursalActual()
  const [sucursalId, setSucursalId] = useState<number | undefined>(undefined)
  const [errores, setErrores] = useState<ErroresCliente & { autorizado?: string; general?: string }>({})
  const [erroresCuenta, setErroresCuenta] = useState<Partial<Record<'nombre' | 'email' | 'celular' | 'password', string>>>({})

  function cambiar(campo: keyof ValoresCliente, valor: string) {
    setV((x) => ({ ...x, [campo]: valor }))
    if (errores[campo]) setErrores((e) => ({ ...e, [campo]: undefined }))
  }

  function enviar(e: FormEvent) {
    e.preventDefault()
    setErrores({})
    setErroresCuenta({})
    crear.mutate(
      {
        ...v,
        autorizado,
        sucursal_id: sucursalId ?? sucursalPorDefecto(sucursal),
        cuenta: conCuenta
          ? {
              nombre: cuenta.nombre,
              email: cuenta.email || undefined,
              celular: cuenta.celular || undefined,
              password_temporal: cuenta.password_temporal,
            }
          : undefined,
      },
      {
        onSuccess: (r) =>
          navigate(`/clientes/${r.cliente.id}`, { replace: true, state: { vinculado: r.vinculado, creado: !r.vinculado } }),
        onError: (err) => {
          if (esErrorApi(err) && err.campo?.startsWith('cuenta_')) {
            setErroresCuenta({ [err.campo.slice('cuenta_'.length)]: err.message })
          } else if (esErrorApi(err) && err.campo) {
            setErrores({ [err.campo]: err.message })
          } else {
            setErrores({ general: err.message })
          }
        },
      },
    )
  }

  return (
    <form onSubmit={enviar} noValidate className="mx-auto max-w-3xl">
      <Link to="/clientes" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
        <ArrowLeft className="size-4" aria-hidden="true" /> Clientes
      </Link>
      <PageHeader
        titulo="Agregar cliente"
        icono={UserRound}
        acciones={
          <Boton type="submit" cargando={crear.isPending}>
            Guardar cliente
          </Boton>
        }
      />
      {errores.general && (
        <div className="mb-4">
          <Alerta tipo="error">{errores.general}</Alerta>
        </div>
      )}

      <div className="flex flex-col gap-4">
        <Tarjeta className="p-5">
          <h2 className="mb-1 text-sm font-semibold">Ferretería</h2>
          <p className="mb-4 text-sm text-zinc-600">
            Para las ferreterías que ya te compran por fuera. Las que te hacen pedidos en la tienda aparecen solas.
          </p>
          <CamposCliente valores={v} errores={errores} cambiar={cambiar} />
        </Tarjeta>

        {sucursal.sucursales.length > 1 && (
          <Tarjeta className="p-5">
            <CampoSucursal
              valor={sucursalId ?? sucursalPorDefecto(sucursal)}
              onCambiar={setSucursalId}
              ayuda="La ferretería queda en Mis clientes de esta sucursal."
            />
          </Tarjeta>
        )}

        <Tarjeta className="p-5">
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={conCuenta}
              onChange={(e) => {
                setConCuenta(e.target.checked)
                if (e.target.checked && !cuenta.password_temporal) setCuenta({ ...cuenta, password_temporal: generarTemporal() })
              }}
              className="mt-0.5 size-4 accent-tinta"
            />
            <span>
              <span className="font-semibold">Crearle una cuenta para la tienda</span>
              <span className="block text-zinc-600">
                Así puede hacerte pedidos en línea. Le das la contraseña temporal y la cambia al ingresar.
              </span>
            </span>
          </label>
          {conCuenta && (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Campo
                  etiqueta="Nombre de quien usará la cuenta"
                  value={cuenta.nombre}
                  onChange={(e) => setCuenta({ ...cuenta, nombre: e.target.value })}
                  maxLength={120}
                  error={erroresCuenta.nombre}
                />
              </div>
              <Campo
                etiqueta="Email para ingresar"
                type="email"
                value={cuenta.email}
                onChange={(e) => setCuenta({ ...cuenta, email: e.target.value })}
                error={erroresCuenta.email}
              />
              <Campo
                etiqueta="o celular para ingresar"
                type="tel"
                value={cuenta.celular}
                onChange={(e) => setCuenta({ ...cuenta, celular: e.target.value })}
                error={erroresCuenta.celular}
              />
              <div className="flex items-end gap-2 sm:col-span-2">
                <div className="flex-1">
                  <Campo
                    etiqueta="Contraseña temporal"
                    value={cuenta.password_temporal}
                    onChange={(e) => setCuenta({ ...cuenta, password_temporal: e.target.value })}
                    autoComplete="off"
                    spellCheck={false}
                    ayuda="Anótala antes de guardar: después no se vuelve a mostrar."
                    error={erroresCuenta.password}
                  />
                </div>
                <Boton
                  type="button"
                  variante="secundario"
                  onClick={() => setCuenta({ ...cuenta, password_temporal: generarTemporal() })}
                  className="mb-5"
                >
                  Generar otra
                </Boton>
              </div>
            </div>
          )}
        </Tarjeta>

        <Tarjeta className="p-5">
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={autorizado}
              onChange={(e) => {
                setAutorizado(e.target.checked)
                setErrores((x) => ({ ...x, autorizado: undefined }))
              }}
              aria-invalid={errores.autorizado ? true : undefined}
              className="mt-0.5 size-4 accent-tinta"
            />
            <span>
              <span className="font-semibold">La ferretería me autorizó a registrar sus datos</span>
              <span className="block text-zinc-600">
                Exigido por la Ley 1581 de protección de datos. Queda registrado quién la agregó y cuándo.
              </span>
            </span>
          </label>
          {errores.autorizado && <p className="mt-2 text-xs text-red-600">{errores.autorizado}</p>}
        </Tarjeta>
      </div>
    </form>
  )
}
