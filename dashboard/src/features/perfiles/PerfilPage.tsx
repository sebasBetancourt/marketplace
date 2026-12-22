import { useState, type FormEvent } from 'react'
import { ArrowLeft, ShieldCheck } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'
import { grupos } from '@/app/grupos'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import {
  nivelDe,
  permisosDe,
  useCrearPerfil,
  useEditarPerfil,
  useModulos,
  usePerfil,
  type Modulo,
  type Nivel,
  type Perfil,
} from '@/features/perfiles/api'
import { esErrorApi } from '@/lib/api/errores'

const niveles: { valor: Nivel; texto: string; ayuda: string }[] = [
  { valor: 'ninguno', texto: 'Sin acceso', ayuda: 'No ve el módulo' },
  { valor: 'ver', texto: 'Ver', ayuda: 'Consulta, sin cambiar nada' },
  { valor: 'gestionar', texto: 'Gestionar', ayuda: 'Consulta y hace cambios' },
]

// Qué permite "gestionar" en cada módulo, para que el dueño sepa qué entrega.
const queGestiona: Record<string, string> = {
  pedidos: 'confirmar, rechazar, entregar y poner precios acordados',
  catalogo: 'crear, editar e importar productos',
  stock: 'registrar entradas, conteos, salidas e importar inventario',
  clientes: 'registrar ferreterías y editar sus datos',
  bonos: 'crear reglas de bono y ajustar saldos',
  despachos: 'generar, anular y compartir guías de despacho',
  cartera: 'registrar y anular pagos, condiciones de crédito y bloqueo',
  compras: 'registrar y anular compras, terceros y notas de ajuste',
  informes: 'descargar los informes en CSV',
}

function Volver() {
  return (
    <Link to="/perfiles" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
      <ArrowLeft className="size-4" aria-hidden="true" /> Perfiles
    </Link>
  )
}

// /perfiles/nuevo y /perfiles/:id
export function PerfilPage() {
  const { id } = useParams()
  const nuevo = id === 'nuevo'
  const perfil = usePerfil(nuevo ? undefined : Number(id))
  const modulos = useModulos()

  if (perfil.isError) {
    return (
      <>
        <Volver />
        {esErrorApi(perfil.error, 404) ? (
          <EstadoVacio icono={ShieldCheck} titulo="No encontramos este perfil" descripcion="Puede que el enlace esté incompleto." />
        ) : (
          <Alerta tipo="error">No pudimos cargar el perfil. {perfil.error.message}</Alerta>
        )}
      </>
    )
  }
  if (!modulos.data || (!nuevo && !perfil.data)) {
    return (
      <>
        <Volver />
        <div className="h-64 animate-pulse rounded-xl bg-white" aria-label="Cargando" />
      </>
    )
  }
  return <Formulario modulos={modulos.data} perfil={nuevo ? undefined : perfil.data} key={perfil.data?.id ?? 'nuevo'} />
}

function Formulario({ modulos, perfil }: { modulos: Modulo[]; perfil?: Perfil }) {
  const navigate = useNavigate()
  const crear = useCrearPerfil()
  const editar = useEditarPerfil(perfil?.id ?? 0)
  const inicial = {
    nombre: perfil?.nombre ?? '',
    niveles: Object.fromEntries(modulos.map((m) => [m.clave, nivelDe(m, perfil?.permisos ?? [])])) as Record<string, Nivel>,
  }
  const [v, setV] = useState(inicial)
  const [error, setError] = useState<{ campo?: string; mensaje: string } | null>(null)
  const [guardado, setGuardado] = useState(false)
  const cambiado = JSON.stringify(v) !== JSON.stringify(inicial)
  const porGrupo = grupos
    .map((g) => ({ ...g, modulos: modulos.filter((m) => m.grupo === g.clave) }))
    .filter((g) => g.modulos.length > 0)

  function enviar(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!v.nombre.trim()) return setError({ campo: 'nombre', mensaje: 'Ponle un nombre, por ejemplo "Despachador"' })
    const body = { nombre: v.nombre, permisos: permisosDe(modulos, v.niveles) }
    const alFallar = (err: Error) => setError({ campo: esErrorApi(err) ? err.campo : undefined, mensaje: err.message })
    if (perfil) {
      editar.mutate(body, { onSuccess: () => setGuardado(true), onError: alFallar })
    } else {
      crear.mutate(body, { onSuccess: (p) => navigate(`/perfiles/${p.id}`, { replace: true }), onError: alFallar })
    }
  }

  return (
    <form onSubmit={enviar} noValidate className="mx-auto max-w-3xl">
      <Volver />
      <PageHeader
        titulo={perfil ? perfil.nombre : 'Crear perfil'}
        icono={ShieldCheck}
        acciones={
          <Boton type="submit" cargando={crear.isPending || editar.isPending} disabled={!!perfil && !cambiado}>
            {perfil ? 'Guardar cambios' : 'Crear perfil'}
          </Boton>
        }
      />
      <div className="mb-4 flex flex-col gap-2 empty:hidden">
        {guardado && !cambiado && (
          <Alerta tipo="info">Cambios guardados. Aplican de inmediato a los usuarios con este perfil.</Alerta>
        )}
        {error && !error.campo && <Alerta tipo="error">{error.mensaje}</Alerta>}
        {perfil && perfil.usuarios > 0 && (
          <p className="text-sm text-zinc-600">
            {perfil.usuarios === 1 ? 'Lo usa 1 persona.' : `Lo usan ${perfil.usuarios} personas.`}
          </p>
        )}
      </div>

      <Tarjeta className="mb-4 p-5">
        <Campo
          etiqueta="Nombre del perfil"
          value={v.nombre}
          onChange={(e) => {
            setV((x) => ({ ...x, nombre: e.target.value }))
            setGuardado(false)
          }}
          maxLength={60}
          placeholder="Despachador"
          error={error?.campo === 'nombre' ? error.mensaje : undefined}
        />
      </Tarjeta>

      <h2 className="mb-2 text-sm font-semibold">Qué puede hacer</h2>
      {porGrupo.map((g) => (
        <Tarjeta key={g.clave} className="mb-3 overflow-hidden">
          <h3 className="border-b border-zinc-200 bg-zinc-50 px-4 py-2 text-xs font-semibold tracking-wide text-zinc-600 uppercase">
            {g.etiqueta}
          </h3>
          <ul className="divide-y divide-zinc-100">
            {g.modulos.map((m) => (
              <li key={m.clave} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-zinc-900">{m.nombre}</p>
                  <p className="text-xs text-zinc-500">Gestionar: {queGestiona[m.clave] ?? 'hacer cambios'}.</p>
                </div>
                <fieldset className="flex shrink-0 overflow-hidden rounded-lg border border-zinc-300">
                  <legend className="sr-only">Acceso a {m.nombre}</legend>
                  {niveles.map((n) => {
                    const activo = v.niveles[m.clave] === n.valor
                    return (
                      <label
                        key={n.valor}
                        title={n.ayuda}
                        className={`cursor-pointer border-l border-zinc-300 px-3 py-1.5 text-sm first:border-l-0 ${
                          activo ? 'bg-tinta font-medium text-white' : 'bg-white text-zinc-700 hover:bg-zinc-50'
                        }`}
                      >
                        <input
                          type="radio"
                          name={`nivel-${m.clave}`}
                          value={n.valor}
                          checked={activo}
                          onChange={() => {
                            setV((x) => ({ ...x, niveles: { ...x.niveles, [m.clave]: n.valor } }))
                            setGuardado(false)
                          }}
                          className="sr-only"
                          aria-label={`${m.nombre}: ${n.texto}`}
                        />
                        {n.texto}
                      </label>
                    )
                  })}
                </fieldset>
              </li>
            ))}
          </ul>
        </Tarjeta>
      ))}
      {error?.campo === 'permisos' && <Alerta tipo="error">{error.mensaje}</Alerta>}
      <p className="mt-3 text-xs text-zinc-500">
        Usuarios, sucursales y los datos de la cuenta los administra solo el dueño: no se pueden dar en un perfil.
      </p>
    </form>
  )
}
