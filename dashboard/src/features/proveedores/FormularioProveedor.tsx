import { useState, type FormEvent } from 'react'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import type { DatosProveedor, ProveedorDetalle, VisibilidadPrecios } from '@/features/proveedores/api'
import { visibilidades } from '@/features/proveedores/visibilidad'
import { esErrorApi } from '@/lib/api/errores'

type Valores = Required<DatosProveedor>
type Errores = Partial<Record<keyof Valores | 'general', string>>

function desde(p: ProveedorDetalle): Valores {
  return {
    nombre: p.nombre,
    nit: p.nit ?? '',
    ciudad: p.ciudad,
    direccion: p.direccion ?? '',
    whatsapp: p.whatsapp ?? '',
    email: p.email ?? '',
    visibilidad_precios: p.visibilidad_precios,
  }
}

// Datos de la distribuidora y quién ve sus precios. Lo usan el superadmin
// (Proveedores) y cada distribuidora (Mi distribuidora).
export function FormularioProveedor({
  proveedor,
  guardar,
  guardando,
}: {
  proveedor: ProveedorDetalle
  guardar: (d: DatosProveedor, callbacks: { onSuccess: (p: ProveedorDetalle) => void; onError: (e: Error) => void }) => void
  guardando: boolean
}) {
  const [v, setV] = useState<Valores>(() => desde(proveedor))
  const [errores, setErrores] = useState<Errores>({})
  const [guardado, setGuardado] = useState(false)
  const cambiado = JSON.stringify(v) !== JSON.stringify(desde(proveedor))

  function cambiar<K extends keyof Valores>(campo: K, valor: Valores[K]) {
    setV((x) => ({ ...x, [campo]: valor }))
    setGuardado(false)
    if (errores[campo]) setErrores((e) => ({ ...e, [campo]: undefined }))
  }

  function enviar(e: FormEvent) {
    e.preventDefault()
    setErrores({})
    guardar(v, {
      // Se toma lo que guardó la API (el WhatsApp vuelve normalizado: +57...).
      onSuccess: (p) => {
        setV(desde(p))
        setGuardado(true)
      },
      onError: (err) => setErrores(esErrorApi(err) && err.campo ? { [err.campo]: err.message } : { general: err.message }),
    })
  }

  return (
    <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
      {guardado && !cambiado && <Alerta tipo="info">Cambios guardados. La tienda los muestra en menos de un minuto.</Alerta>}
      {errores.general && <Alerta tipo="error">{errores.general}</Alerta>}

      <Tarjeta className="p-5">
        <h2 className="mb-4 text-sm font-semibold">Quién ve los precios en la tienda</h2>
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
                aria-describedby={`visibilidad-${op}`}
                checked={v.visibilidad_precios === op}
                onChange={() => cambiar('visibilidad_precios', op)}
                className="mt-0.5 size-4 accent-tinta"
              />
              <span>
                <span className="font-medium">{visibilidades[op].texto}</span>
                <span id={`visibilidad-${op}`} className="block text-zinc-600">
                  {visibilidades[op].ayuda}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
        {errores.visibilidad_precios && <p className="mt-2 text-xs text-red-600">{errores.visibilidad_precios}</p>}
      </Tarjeta>

      <Tarjeta className="p-5">
        <h2 className="mb-4 text-sm font-semibold">Datos de la distribuidora</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Campo
              etiqueta="Nombre comercial"
              value={v.nombre}
              onChange={(e) => cambiar('nombre', e.target.value)}
              maxLength={200}
              ayuda={`La dirección en la tienda no cambia: /proveedores/${proveedor.slug}`}
              error={errores.nombre}
            />
          </div>
          <Campo etiqueta="NIT (opcional)" value={v.nit} onChange={(e) => cambiar('nit', e.target.value)} maxLength={30} error={errores.nit} />
          <Campo etiqueta="Ciudad" value={v.ciudad} onChange={(e) => cambiar('ciudad', e.target.value)} maxLength={100} error={errores.ciudad} />
          <div className="sm:col-span-2">
            <Campo
              etiqueta="Dirección (opcional)"
              value={v.direccion}
              onChange={(e) => cambiar('direccion', e.target.value)}
              maxLength={300}
              error={errores.direccion}
            />
          </div>
          <Campo
            etiqueta="WhatsApp para pedidos"
            type="tel"
            value={v.whatsapp}
            onChange={(e) => cambiar('whatsapp', e.target.value)}
            ayuda="Las ferreterías lo usan para escribirte sobre sus pedidos."
            error={errores.whatsapp}
          />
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

      <div>
        <Boton type="submit" cargando={guardando} disabled={!cambiado}>
          Guardar cambios
        </Boton>
      </div>
    </form>
  )
}
