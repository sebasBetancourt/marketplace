import { useState, type FormEvent } from 'react'
import { ArrowLeft, Warehouse } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { Insignia } from '@/components/ui/Insignia'
import type { VisibilidadPrecios } from '@/features/proveedores/api'
import { visibilidades } from '@/features/proveedores/visibilidad'
import {
  useCambiarActivaSucursal,
  useCrearSucursal,
  useEditarSucursal,
  useSucursal,
  type DatosSucursal,
  type Sucursal,
} from '@/features/sucursales/api'
import { TarjetaMoraSucursal } from '@/features/mora/TarjetaMoraSucursal'
import { esErrorApi } from '@/lib/api/errores'

type Valores = Required<DatosSucursal>
type Errores = Partial<Record<keyof Valores | 'general', string>>

const vacio: Valores = {
  nombre: '',
  slug: '',
  ciudad: '',
  direccion: '',
  whatsapp: '',
  email: '',
  visibilidad_precios: 'registrados',
  plazo_credito_defecto: 30,
  // Al crear: RC y sin fecha de corte (se cambian al editar).
  prefijo_recibo: null,
  prefijo_guia: null,
  prefijo_venta: null,
  fecha_corte_cartera: null,
}

function desde(s: Sucursal): Valores {
  return {
    nombre: s.nombre,
    slug: s.slug,
    ciudad: s.ciudad,
    direccion: s.direccion ?? '',
    whatsapp: s.whatsapp ?? '',
    email: s.email ?? '',
    visibilidad_precios: s.visibilidad_precios,
    plazo_credito_defecto: s.plazo_credito_defecto,
    prefijo_recibo: s.prefijo_recibo,
    prefijo_guia: s.prefijo_guia,
    prefijo_venta: s.prefijo_venta,
    fecha_corte_cartera: s.fecha_corte_cartera?.slice(0, 10) ?? '',
  }
}

function Volver() {
  return (
    <Link to="/sucursales" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
      <ArrowLeft className="size-4" aria-hidden="true" /> Sucursales
    </Link>
  )
}

// Crear (/sucursales/nueva) o editar (/sucursales/:id) una sucursal.
export function SucursalPage() {
  const { id } = useParams()
  const nueva = id === 'nueva'
  const consulta = useSucursal(nueva ? undefined : Number(id))

  if (nueva) return <Formulario />
  if (consulta.isError) {
    return (
      <>
        <Volver />
        {esErrorApi(consulta.error, 404) ? (
          <EstadoVacio icono={Warehouse} titulo="No encontramos esta sucursal" descripcion="Puede que el enlace esté incompleto." />
        ) : (
          <Alerta tipo="error">No pudimos cargar la sucursal. {consulta.error.message}</Alerta>
        )}
      </>
    )
  }
  if (!consulta.data) {
    return (
      <>
        <Volver />
        <div className="h-64 animate-pulse rounded-xl bg-white" aria-label="Cargando" />
      </>
    )
  }
  return <Formulario sucursal={consulta.data} key={consulta.data.id} />
}

function Formulario({ sucursal }: { sucursal?: Sucursal }) {
  const navigate = useNavigate()
  const crear = useCrearSucursal()
  const editar = useEditarSucursal(sucursal?.id ?? 0)
  const [v, setV] = useState<Valores>(() => (sucursal ? desde(sucursal) : vacio))
  const [errores, setErrores] = useState<Errores>({})
  const [guardado, setGuardado] = useState(false)
  const inicial = sucursal ? desde(sucursal) : vacio
  const cambiado = JSON.stringify(v) !== JSON.stringify(inicial)
  const guardando = crear.isPending || editar.isPending

  function cambiar<K extends keyof Valores>(campo: K, valor: Valores[K]) {
    setV((x) => ({ ...x, [campo]: valor }))
    setGuardado(false)
    if (errores[campo]) setErrores((e) => ({ ...e, [campo]: undefined }))
  }

  function enviar(e: FormEvent) {
    e.preventDefault()
    setErrores({})
    const alFallar = (err: Error) =>
      setErrores(esErrorApi(err) && err.campo ? { [err.campo]: err.message } : { general: err.message })
    if (!sucursal) {
      crear.mutate(v, { onSuccess: (s) => navigate(`/sucursales/${s.id}`, { replace: true }), onError: alFallar })
    } else {
      editar.mutate(v, {
        onSuccess: (s) => {
          setV(desde(s))
          setGuardado(true)
        },
        onError: alFallar,
      })
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <Volver />
      <PageHeader
        titulo={sucursal ? sucursal.nombre : 'Nueva sucursal'}
        icono={Warehouse}
        acciones={
          sucursal && (
            <div className="flex gap-1">
              {sucursal.es_principal && <Insignia tono="amarillo">Principal</Insignia>}
              <Insignia tono={sucursal.activa ? 'verde' : 'gris'}>{sucursal.activa ? 'Activa' : 'Desactivada'}</Insignia>
            </div>
          )
        }
      />

      <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
        {guardado && !cambiado && <Alerta tipo="info">Cambios guardados.</Alerta>}
        {errores.general && <Alerta tipo="error">{errores.general}</Alerta>}

        <Tarjeta className="p-5">
          <h2 className="mb-4 text-sm font-semibold">Cómo se ve en la tienda</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Campo
                etiqueta="Nombre"
                value={v.nombre}
                onChange={(e) => cambiar('nombre', e.target.value)}
                maxLength={120}
                placeholder="Ej.: Distribuidora de comida"
                ayuda="Es el nombre del vendedor que ven las ferreterías."
                error={errores.nombre}
              />
            </div>
            <div className="sm:col-span-2">
              {!sucursal || sucursal.slug_editable ? (
                <Campo
                  etiqueta="Dirección de su página (opcional)"
                  value={v.slug}
                  onChange={(e) => cambiar('slug', e.target.value.toLowerCase())}
                  maxLength={80}
                  placeholder={sucursal ? undefined : 'Sale del nombre si la dejas vacía'}
                  ayuda="Solo minúsculas, números y guiones. No se puede cambiar cuando ya tenga pedidos."
                  error={errores.slug}
                />
              ) : (
                <p className="text-sm text-zinc-600">
                  Su página en la tienda: <span className="font-medium text-zinc-900">/proveedores/{sucursal.slug}</span>
                  <span className="block text-xs text-zinc-500">
                    {sucursal.es_principal
                      ? 'La sucursal principal usa la dirección de tu cuenta.'
                      : 'Ya tiene pedidos: la dirección no cambia para no romper enlaces.'}
                  </span>
                </p>
              )}
            </div>
            <Campo etiqueta="Ciudad" value={v.ciudad} onChange={(e) => cambiar('ciudad', e.target.value)} maxLength={100} error={errores.ciudad} />
            <Campo
              etiqueta="WhatsApp para pedidos (opcional)"
              type="tel"
              value={v.whatsapp}
              onChange={(e) => cambiar('whatsapp', e.target.value)}
              error={errores.whatsapp}
            />
            <div className="sm:col-span-2">
              <Campo
                etiqueta="Dirección física (opcional)"
                value={v.direccion}
                onChange={(e) => cambiar('direccion', e.target.value)}
                maxLength={300}
                error={errores.direccion}
              />
            </div>
            <Campo
              etiqueta="Email (opcional)"
              type="email"
              value={v.email}
              onChange={(e) => cambiar('email', e.target.value)}
              maxLength={254}
              error={errores.email}
            />
          </div>
        </Tarjeta>

        <Tarjeta className="p-5">
          <h2 className="mb-4 text-sm font-semibold">Quién ve los precios de esta sucursal</h2>
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">Visibilidad de precios</legend>
            {(Object.keys(visibilidades) as VisibilidadPrecios[]).map((op) => (
              <label
                key={op}
                className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm ${
                  v.visibilidad_precios === op ? 'border-tinta bg-zinc-50' : 'border-zinc-200 hover:border-zinc-400'
                }`}
              >
                <input
                  type="radio"
                  name="visibilidad"
                  value={op}
                  aria-label={visibilidades[op].texto}
                  aria-describedby={`vis-${op}`}
                  checked={v.visibilidad_precios === op}
                  onChange={() => cambiar('visibilidad_precios', op)}
                  className="mt-0.5 size-4 accent-tinta"
                />
                <span>
                  <span className="font-medium">{visibilidades[op].texto}</span>
                  <span id={`vis-${op}`} className="block text-zinc-600">
                    {visibilidades[op].ayuda}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
        </Tarjeta>

        <Tarjeta className="p-5">
          <h2 className="mb-1 text-sm font-semibold">Crédito y cartera</h2>
          <p className="mb-4 text-sm text-zinc-600">
            Plazo que se propone al pasar un cliente a crédito en esta sucursal. En cada cliente lo puedes cambiar.
          </p>
          <div className="sm:w-56">
            <Campo
              etiqueta="Plazo de crédito por defecto (días)"
              inputMode="numeric"
              value={v.plazo_credito_defecto ?? ''}
              placeholder="30"
              onChange={(e) => {
                const n = Number(e.target.value.replace(/\D/g, '').slice(0, 3))
                cambiar('plazo_credito_defecto', n || null)
              }}
              ayuda="Entre 1 y 365 días."
              error={errores.plazo_credito_defecto}
            />
          </div>
          {sucursal && (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Campo
                etiqueta="Prefijo de los recibos de caja"
                value={v.prefijo_recibo ?? ''}
                onChange={(e) => cambiar('prefijo_recibo', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
                ayuda={`Los recibos quedan ${v.prefijo_recibo || 'RC'}-0001, ${v.prefijo_recibo || 'RC'}-0002… La numeración sigue aunque lo cambies.`}
                error={errores.prefijo_recibo}
              />
              <Campo
                etiqueta="Prefijo de las guías de despacho"
                value={v.prefijo_guia ?? ''}
                onChange={(e) => cambiar('prefijo_guia', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
                ayuda={`Las guías quedan ${v.prefijo_guia || 'GD'}-0001, ${v.prefijo_guia || 'GD'}-0002… La numeración sigue aunque lo cambies.`}
                error={errores.prefijo_guia}
              />
              <Campo
                etiqueta="Prefijo de las ventas de mostrador"
                value={v.prefijo_venta ?? ''}
                onChange={(e) => cambiar('prefijo_venta', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
                ayuda={`Los mini recibos quedan ${v.prefijo_venta || 'VM'}-0001, ${v.prefijo_venta || 'VM'}-0002… La numeración sigue aunque lo cambies.`}
                error={errores.prefijo_venta}
              />
              <Campo
                etiqueta="Fecha de corte con Siscontri (opcional)"
                type="date"
                value={v.fecha_corte_cartera ?? ''}
                onChange={(e) => cambiar('fecha_corte_cartera', e.target.value)}
                ayuda="Hasta esta fecha la cartera vive en Siscontri y se importa como saldo inicial."
                error={errores.fecha_corte_cartera}
              />
            </div>
          )}
        </Tarjeta>

        <div>
          <Boton type="submit" cargando={guardando} disabled={!cambiado}>
            {sucursal ? 'Guardar cambios' : 'Crear sucursal'}
          </Boton>
        </div>
      </form>

      {sucursal && <TarjetaMoraSucursal sucursalId={sucursal.id} />}
      {sucursal && !sucursal.es_principal && <Activacion sucursal={sucursal} />}
    </div>
  )
}

function Activacion({ sucursal }: { sucursal: Sucursal }) {
  const cambiar = useCambiarActivaSucursal(sucursal.id)
  const [confirmando, setConfirmando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function aplicar(activa: boolean) {
    setError(null)
    cambiar.mutate(activa, { onSuccess: () => setConfirmando(false), onError: (e) => setError(e.message) })
  }

  return (
    <Tarjeta className="mt-6 p-5">
      <h2 className="mb-1 text-sm font-semibold">{sucursal.activa ? 'Desactivar sucursal' : 'Activar sucursal'}</h2>
      <p className="mb-3 text-sm text-zinc-600">
        {sucursal.activa
          ? 'Sus productos dejan de verse en la tienda y no recibe pedidos nuevos. Los pedidos abiertos siguen su curso.'
          : 'Sus productos vuelven a verse en la tienda.'}
      </p>
      {error && (
        <div className="mb-3">
          <Alerta tipo="error">{error}</Alerta>
        </div>
      )}
      {!sucursal.activa ? (
        <Boton variante="secundario" cargando={cambiar.isPending} onClick={() => aplicar(true)}>
          Activar sucursal
        </Boton>
      ) : confirmando ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-zinc-800">¿Desactivar {sucursal.nombre}?</span>
          <Boton cargando={cambiar.isPending} onClick={() => aplicar(false)} className="!bg-red-700 hover:!bg-red-800">
            Sí, desactivar
          </Boton>
          <Boton variante="texto" onClick={() => setConfirmando(false)}>
            Cancelar
          </Boton>
        </div>
      ) : (
        <Boton variante="secundario" onClick={() => setConfirmando(true)}>
          Desactivar sucursal
        </Boton>
      )}
    </Tarjeta>
  )
}
