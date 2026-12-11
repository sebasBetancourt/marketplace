import { Campo } from '@/components/ui/Campo'

import type { ErroresCliente, ValoresCliente } from '@/features/clientes/valores'

// Datos de la ferretería: los mismos al registrarla y al editarla.
export function CamposCliente({
  valores: v,
  errores,
  cambiar,
}: {
  valores: ValoresCliente
  errores: ErroresCliente
  cambiar: (campo: keyof ValoresCliente, valor: string) => void
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <Campo
          etiqueta="Razón social"
          value={v.razon_social}
          onChange={(e) => cambiar('razon_social', e.target.value)}
          maxLength={200}
          error={errores.razon_social}
          autoFocus
        />
      </div>
      <Campo
        etiqueta="NIT (opcional)"
        value={v.nit}
        onChange={(e) => cambiar('nit', e.target.value)}
        maxLength={30}
        ayuda="Si ya está registrada con este NIT, quedará en tus clientes sin duplicarla."
        error={errores.nit}
      />
      <Campo
        etiqueta="Teléfono del negocio"
        type="tel"
        value={v.telefono}
        onChange={(e) => cambiar('telefono', e.target.value)}
        placeholder="300 123 4567"
        error={errores.telefono}
      />
      <Campo etiqueta="Ciudad" value={v.ciudad} onChange={(e) => cambiar('ciudad', e.target.value)} maxLength={100} error={errores.ciudad} />
      <Campo
        etiqueta="Dirección"
        value={v.direccion}
        onChange={(e) => cambiar('direccion', e.target.value)}
        maxLength={300}
        error={errores.direccion}
      />
      <div className="sm:col-span-2">
        <Campo
          etiqueta="Email del negocio (opcional)"
          type="email"
          value={v.email}
          onChange={(e) => cambiar('email', e.target.value)}
          maxLength={254}
          error={errores.email}
        />
      </div>
    </div>
  )
}
