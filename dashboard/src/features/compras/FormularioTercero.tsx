import { useState } from 'react'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { Selector } from '@/components/ui/Selector'
import { BuscadorMunicipio } from '@/features/clientes/BuscadorMunicipio'
import type { Municipio } from '@/features/clientes/api'
import { digitoVerificacion, limpiarNumero, tiposDocumento } from '@/features/clientes/documento'
import { useGuardarTercero, type Tercero } from '@/features/compras/api'
import { esErrorApi } from '@/lib/api/errores'

type Valores = {
  tipo_persona: 'natural' | 'juridica'
  tipo_documento: string
  numero: string
  razon_social: string
  nombre_comercial: string
  direccion: string
  municipio: Municipio | null
  email: string
  telefono: string
  responsable_iva: boolean
  activo: boolean
}

function inicial(t?: Tercero): Valores {
  return {
    tipo_persona: t?.tipo_persona ?? 'natural',
    tipo_documento: t?.tipo_documento ?? '13',
    numero: t?.numero ?? '',
    razon_social: t?.razon_social ?? '',
    nombre_comercial: t?.nombre_comercial ?? '',
    direccion: t?.direccion ?? '',
    municipio: t?.municipio_codigo ? { codigo: t.municipio_codigo, nombre: t.municipio ?? '', departamento: '' } as Municipio : null,
    email: t?.email ?? '',
    telefono: t?.telefono ?? '',
    responsable_iva: t?.responsable_iva ?? false,
    activo: t?.activo ?? true,
  }
}

// A quién se le compra (D6): sus datos fiscales, los que pide el documento soporte.
export function FormularioTercero({ tercero, onGuardado, onCancelar }: { tercero?: Tercero; onGuardado: (t: Tercero) => void; onCancelar?: () => void }) {
  const guardar = useGuardarTercero(tercero?.id)
  const [v, setV] = useState<Valores>(() => inicial(tercero))
  const [errores, setErrores] = useState<Record<string, string>>({})
  const cambiar = <K extends keyof Valores>(k: K, valor: Valores[K]) => setV((x) => ({ ...x, [k]: valor }))
  const dv = v.tipo_documento === '31' ? digitoVerificacion(limpiarNumero(v.numero)) : null

  function enviar() {
    setErrores({})
    guardar.mutate(
      {
        tipo_persona: v.tipo_persona,
        tipo_documento: v.tipo_documento,
        numero: v.numero,
        razon_social: v.razon_social,
        nombre_comercial: v.nombre_comercial,
        direccion: v.direccion,
        municipio_codigo: v.municipio?.codigo ?? '',
        email: v.email,
        telefono: v.telefono,
        responsable_iva: v.responsable_iva,
        activo: v.activo,
      },
      {
        onSuccess: onGuardado,
        onError: (err) => setErrores(esErrorApi(err) && err.campo ? { [err.campo]: err.message } : { general: err.message }),
      },
    )
  }

  return (
    <div className="flex flex-col gap-4 text-sm">
      <div className="grid gap-4 sm:grid-cols-2">
        <Selector etiqueta="Tipo de persona" value={v.tipo_persona} onChange={(e) => cambiar('tipo_persona', e.target.value as Valores['tipo_persona'])} error={errores.tipo_persona}>
          <option value="natural">Persona natural</option>
          <option value="juridica">Empresa (persona jurídica)</option>
        </Selector>
        <Selector etiqueta="Tipo de documento" value={v.tipo_documento} onChange={(e) => cambiar('tipo_documento', e.target.value)} error={errores.tipo_documento}>
          {tiposDocumento.map((t) => (
            <option key={t.valor} value={t.valor}>
              {t.texto}
            </option>
          ))}
        </Selector>
        <Campo
          etiqueta="Número de documento"
          value={v.numero}
          onChange={(e) => cambiar('numero', e.target.value)}
          maxLength={20}
          ayuda={dv !== null ? `Dígito de verificación: ${dv}` : undefined}
          error={errores.numero ?? errores.dv}
        />
        <Campo etiqueta={v.tipo_persona === 'juridica' ? 'Razón social' : 'Nombre completo'} value={v.razon_social} onChange={(e) => cambiar('razon_social', e.target.value)} maxLength={200} error={errores.razon_social} />
        <Campo etiqueta="Nombre comercial (opcional)" value={v.nombre_comercial} onChange={(e) => cambiar('nombre_comercial', e.target.value)} maxLength={200} error={errores.nombre_comercial} />
        <Campo etiqueta="Dirección" value={v.direccion} onChange={(e) => cambiar('direccion', e.target.value)} maxLength={200} error={errores.direccion} />
        <BuscadorMunicipio valor={v.municipio} onCambiar={(m) => cambiar('municipio', m)} error={errores.municipio_codigo} />
        <Campo etiqueta="Teléfono (opcional)" type="tel" value={v.telefono} onChange={(e) => cambiar('telefono', e.target.value)} placeholder="300 123 4567" error={errores.telefono} />
        <Campo etiqueta="Correo (opcional)" type="email" value={v.email} onChange={(e) => cambiar('email', e.target.value)} maxLength={200} error={errores.email} />
      </div>
      <p className="-mt-2 text-xs text-zinc-500">El documento soporte pide el municipio y la dirección del vendedor.</p>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={v.responsable_iva} onChange={(e) => cambiar('responsable_iva', e.target.checked)} className="size-4 accent-tinta" />
        Responsable de IVA (factura con IVA)
      </label>
      {tercero && (
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={v.activo} onChange={(e) => cambiar('activo', e.target.checked)} className="size-4 accent-tinta" />
          Activo (sale al registrar compras)
        </label>
      )}
      {errores.general && <Alerta tipo="error">{errores.general}</Alerta>}
      <div className="flex gap-2">
        <Boton cargando={guardar.isPending} onClick={enviar}>
          {tercero ? 'Guardar cambios' : 'Registrar tercero'}
        </Boton>
        {onCancelar && (
          <Boton variante="secundario" onClick={onCancelar}>
            Cancelar
          </Boton>
        )}
      </div>
    </div>
  )
}
