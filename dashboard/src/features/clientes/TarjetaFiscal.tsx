import { useState, type FormEvent, type ReactNode } from 'react'
import { ExternalLink, Receipt } from 'lucide-react'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { Selector } from '@/components/ui/Selector'
import {
  useEditarFiscal,
  type ClienteDetalle,
  type DatosFiscalesEntrada,
  type Municipio,
  type Responsabilidad,
} from '@/features/clientes/api'
import { BuscadorMunicipio } from '@/features/clientes/BuscadorMunicipio'
import {
  digitoVerificacion,
  limpiarNumero,
  nombreTipoDocumento,
  responsabilidades,
  textoFaltante,
  tiposDocumento,
} from '@/features/clientes/documento'
import { esErrorApi } from '@/lib/api/errores'
import { formatoFechaHora } from '@/lib/fecha'

// Datos de facturación de la ferretería (los que pide Factus). Son compartidos:
// los ven y editan todas las cuentas que la tienen como cliente y la ferretería.
export function TarjetaFiscal({ cliente, puedeEditar }: { cliente: ClienteDetalle; puedeEditar: boolean }) {
  const [editando, setEditando] = useState(false)
  const f = cliente.fiscal

  return (
    <Tarjeta className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold">
          <Receipt className="size-4" aria-hidden="true" /> Datos de facturación
        </h2>
        {puedeEditar && !editando && (
          <Boton variante="secundario" onClick={() => setEditando(true)}>
            Editar datos
          </Boton>
        )}
      </div>
      {editando ? (
        <Formulario cliente={cliente} alTerminar={() => setEditando(false)} />
      ) : (
        <div className="flex flex-col gap-3 px-4 py-3 text-sm">
          {!f.completo && (
            <Alerta tipo="aviso">
              Faltan datos para facturar: {f.faltantes.map((x) => textoFaltante[x] ?? x).join(', ')}.
            </Alerta>
          )}
          <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
            <Dato titulo="Razón social o nombre">{f.razon_social}</Dato>
            {f.nombre_comercial && <Dato titulo="Nombre comercial">{f.nombre_comercial}</Dato>}
            <Dato titulo={f.tipo_documento ? nombreTipoDocumento(f.tipo_documento) : 'Documento'}>{f.documento ?? '—'}</Dato>
            <Dato titulo="Tipo de persona">
              {f.tipo_persona === 'juridica' ? 'Persona jurídica' : f.tipo_persona === 'natural' ? 'Persona natural' : '—'}
            </Dato>
            <Dato titulo="Responsabilidades fiscales">
              {f.responsabilidades.includes('R-99-PN')
                ? 'No aplica'
                : f.responsabilidades.map((r) => responsabilidades.find((x) => x.valor === r)?.texto ?? r).join(', ')}
            </Dato>
            <Dato titulo="IVA">{f.tributo === '01' ? 'Responsable de IVA' : 'No responsable de IVA'}</Dato>
            <Dato titulo="Municipio">{f.municipio ? `${f.municipio.nombre}, ${f.municipio.departamento}` : '—'}</Dato>
            <Dato titulo="Dirección">{f.direccion}</Dato>
            <Dato titulo="Teléfono">{f.telefono}</Dato>
            <Dato titulo="Email">{f.email ?? '—'}</Dato>
            <Dato titulo="Correo de facturación">
              {f.email_facturacion ?? (f.email ? <span className="text-zinc-500">El mismo email</span> : '—')}
            </Dato>
            <Dato titulo="Ubicación del local">
              {f.ubicacion ? (
                <a
                  href={f.ubicacion.enlace_maps}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-marca-texto hover:underline"
                >
                  Ver en Google Maps <ExternalLink className="size-3.5" aria-hidden="true" />
                </a>
              ) : (
                '—'
              )}
            </Dato>
          </dl>
          {f.actualizado_en && (
            <p className="text-xs text-zinc-500">
              Última edición: {f.actualizado_por}, {formatoFechaHora(f.actualizado_en)}
            </p>
          )}
        </div>
      )}
    </Tarjeta>
  )
}

function Dato({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-zinc-500">{titulo}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  )
}

type Valores = {
  tipo_persona: '' | 'juridica' | 'natural'
  tipo_documento: string
  numero_documento: string
  razon_social: string
  nombre_comercial: string
  responsabilidades: Responsabilidad[]
  iva: boolean
  municipio: Municipio | null
  direccion: string
  telefono: string
  email: string
  email_facturacion: string
  ubicacion: string
}

type Errores = Partial<Record<keyof DatosFiscalesEntrada | 'general', string>>

function iniciales(c: ClienteDetalle): Valores {
  const f = c.fiscal
  return {
    tipo_persona: f.tipo_persona ?? '',
    tipo_documento: f.tipo_documento ?? '',
    numero_documento: f.numero_documento ?? '',
    razon_social: f.razon_social,
    nombre_comercial: f.nombre_comercial ?? '',
    responsabilidades: f.responsabilidades.filter((r) => r !== 'R-99-PN'),
    iva: f.tributo === '01',
    municipio: f.municipio,
    direccion: f.direccion,
    telefono: f.telefono,
    email: f.email ?? '',
    email_facturacion: f.email_facturacion ?? '',
    ubicacion: f.ubicacion ? `${f.ubicacion.latitud}, ${f.ubicacion.longitud}` : '',
  }
}

// Enlace para comprobar la ubicación antes de guardar: solo coordenadas o
// enlaces de Google Maps (nunca otro dominio en el href).
function enlaceComprobar(texto: string): string | null {
  const t = texto.trim()
  const par = t.match(/^(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/)
  if (par) return `https://www.google.com/maps/search/?api=1&query=${par[1]},${par[2]}`
  try {
    const u = new URL(t)
    const host = u.hostname.toLowerCase()
    const esMaps =
      host.startsWith('maps.google.') || (/^(www\.)?google\.[a-z.]+$/.test(host) && u.pathname.startsWith('/maps'))
    return u.protocol === 'https:' && esMaps ? u.toString() : null
  } catch {
    return null
  }
}

function Formulario({ cliente, alTerminar }: { cliente: ClienteDetalle; alTerminar: () => void }) {
  const editar = useEditarFiscal(cliente.id)
  const [v, setV] = useState<Valores>(() => iniciales(cliente))
  const [errores, setErrores] = useState<Errores>({})

  function cambiar<K extends keyof Valores>(campo: K, valor: Valores[K]) {
    setV((x) => ({ ...x, [campo]: valor }))
    const clave = campo === 'municipio' ? 'municipio_codigo' : campo === 'iva' ? 'tributo' : campo
    setErrores((x) => ({ ...x, [clave]: undefined, ...(campo === 'numero_documento' ? { dv: undefined } : {}) }))
  }

  const esNIT = v.tipo_documento === '31'
  const numero = limpiarNumero(v.numero_documento)
  const dv = esNIT ? digitoVerificacion(numero) : null
  const comprobar = enlaceComprobar(v.ubicacion)

  function enviar(e: FormEvent) {
    e.preventDefault()
    setErrores({})
    editar.mutate(
      {
        tipo_persona: v.tipo_persona,
        tipo_documento: v.tipo_documento,
        numero_documento: v.numero_documento,
        razon_social: v.razon_social,
        nombre_comercial: v.nombre_comercial,
        responsabilidades: v.responsabilidades,
        tributo: v.iva ? '01' : 'ZZ',
        municipio_codigo: v.municipio?.codigo ?? '',
        direccion: v.direccion,
        telefono: v.telefono,
        email: v.email,
        email_facturacion: v.email_facturacion,
        ubicacion: v.ubicacion,
      },
      {
        onSuccess: alTerminar,
        onError: (err) => {
          if (!esErrorApi(err) || !err.campo) return setErrores({ general: err.message })
          // El DV se escribe pegado al número: el error va en ese campo.
          const campo = err.campo === 'dv' ? 'numero_documento' : err.campo
          setErrores({ [campo]: err.message })
        },
      },
    )
  }

  return (
    <form onSubmit={enviar} noValidate className="flex flex-col gap-4 px-4 py-4">
      <Alerta tipo="aviso">
        Estos datos los ven todas las distribuidoras que tienen a esta ferretería como cliente, y la ferretería en la tienda.
        Cada cambio queda registrado.
      </Alerta>
      {errores.general && <Alerta tipo="error">{errores.general}</Alerta>}

      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-sm font-medium text-zinc-800">Tipo de persona</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          {(['juridica', 'natural'] as const).map((t) => (
            <label key={t} className="flex items-center gap-1.5">
              <input
                type="radio"
                name="tipo_persona"
                checked={v.tipo_persona === t}
                onChange={() => {
                  cambiar('tipo_persona', t)
                  if (t === 'juridica' && !v.tipo_documento) cambiar('tipo_documento', '31')
                }}
                className="size-4 accent-tinta"
              />
              {t === 'juridica' ? 'Persona jurídica (empresa)' : 'Persona natural'}
            </label>
          ))}
        </div>
        {errores.tipo_persona && <p className="text-xs text-red-600">{errores.tipo_persona}</p>}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-[14rem_1fr]">
        <Selector
          etiqueta="Tipo de documento"
          value={v.tipo_documento}
          onChange={(e) => cambiar('tipo_documento', e.target.value)}
          error={errores.tipo_documento}
        >
          <option value="">Sin documento</option>
          {tiposDocumento.map((t) => (
            <option key={t.valor} value={t.valor} disabled={v.tipo_persona === 'juridica' && t.valor !== '31'}>
              {t.texto}
            </option>
          ))}
        </Selector>
        <Campo
          etiqueta={esNIT ? 'NIT' : 'Número de documento'}
          value={v.numero_documento}
          onChange={(e) => cambiar('numero_documento', e.target.value)}
          maxLength={30}
          disabled={!v.tipo_documento}
          placeholder={esNIT ? '900123456' : undefined}
          ayuda={
            esNIT && dv !== null && numero.length >= 6
              ? `Dígito de verificación: ${dv} (queda ${numero}-${dv})`
              : esNIT
                ? 'Sin el dígito de verificación: lo calculamos.'
                : undefined
          }
          error={errores.numero_documento}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Campo
          etiqueta={v.tipo_persona === 'natural' ? 'Nombre completo' : 'Razón social'}
          value={v.razon_social}
          onChange={(e) => cambiar('razon_social', e.target.value)}
          maxLength={200}
          error={errores.razon_social}
        />
        <Campo
          etiqueta="Nombre comercial (opcional)"
          value={v.nombre_comercial}
          onChange={(e) => cambiar('nombre_comercial', e.target.value)}
          maxLength={200}
          ayuda="El nombre del aviso, si es distinto."
          error={errores.nombre_comercial}
        />
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-zinc-800">Responsabilidades fiscales</legend>
        <p className="-mt-1 text-xs text-zinc-500">Están en el RUT. Si no tiene ninguna, déjalas sin marcar.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {responsabilidades.map((r) => (
            <label key={r.valor} className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={v.responsabilidades.includes(r.valor)}
                onChange={(e) =>
                  cambiar(
                    'responsabilidades',
                    e.target.checked ? [...v.responsabilidades, r.valor] : v.responsabilidades.filter((x) => x !== r.valor),
                  )
                }
                className="mt-0.5 size-4 accent-tinta"
              />
              <span>
                {r.texto} <span className="text-zinc-500">({r.valor})</span>
                <span className="block text-xs text-zinc-500">{r.ayuda}</span>
              </span>
            </label>
          ))}
        </div>
        {errores.responsabilidades && <p className="text-xs text-red-600">{errores.responsabilidades}</p>}
        <label className="mt-1 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={v.iva} onChange={(e) => cambiar('iva', e.target.checked)} className="size-4 accent-tinta" />
          Responsable de IVA
        </label>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <BuscadorMunicipio valor={v.municipio} onCambiar={(m) => cambiar('municipio', m)} error={errores.municipio_codigo} />
        <Campo
          etiqueta="Dirección"
          value={v.direccion}
          onChange={(e) => cambiar('direccion', e.target.value)}
          maxLength={300}
          error={errores.direccion}
        />
        <Campo
          etiqueta="Teléfono"
          type="tel"
          value={v.telefono}
          onChange={(e) => cambiar('telefono', e.target.value)}
          error={errores.telefono}
        />
        <Campo
          etiqueta="Email"
          type="email"
          value={v.email}
          onChange={(e) => cambiar('email', e.target.value)}
          maxLength={254}
          error={errores.email}
        />
        <Campo
          etiqueta="Correo de facturación (opcional)"
          type="email"
          value={v.email_facturacion}
          onChange={(e) => cambiar('email_facturacion', e.target.value)}
          maxLength={254}
          ayuda="A donde llega la factura electrónica. Si lo dejas vacío, se usa el email."
          error={errores.email_facturacion}
        />
      </div>

      <div className="flex flex-col gap-1">
        <Campo
          etiqueta="Ubicación del local (opcional)"
          value={v.ubicacion}
          onChange={(e) => cambiar('ubicacion', e.target.value)}
          maxLength={2000}
          placeholder="Enlace de Google Maps o 1.2136, -77.2811"
          ayuda="En Google Maps, abre el local y copia el enlace de la barra de direcciones, o mantén presionado el punto y copia las coordenadas. Sirve para la guía de despacho."
          error={errores.ubicacion}
        />
        {comprobar && (
          <a
            href={comprobar}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex w-fit items-center gap-1 text-sm text-marca-texto hover:underline"
          >
            Ver en Google Maps <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>
        )}
      </div>

      <div className="flex gap-2">
        <Boton type="submit" cargando={editar.isPending}>
          Guardar datos
        </Boton>
        <Boton type="button" variante="secundario" onClick={alTerminar}>
          Cancelar
        </Boton>
      </div>
    </form>
  )
}
