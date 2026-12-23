import { useState } from 'react'
import { Percent } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { Insignia } from '@/components/ui/Insignia'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import { formatoDia, nombreCuenta } from '@/features/cartera/textos'
import {
  porcentaje,
  useAprobarInteres,
  useAprobarIntereses,
  useCalcularMora,
  useDescartarInteres,
  useIntereses,
  type EstadoInteres,
  type InteresMora,
} from '@/features/mora/api'
import { formatoCOP } from '@/lib/formato'

const pestanas: { valor: EstadoInteres; texto: string }[] = [
  { valor: 'propuesto', texto: 'Por aprobar' },
  { valor: 'aprobado', texto: 'Cobrados' },
  { valor: 'descartado', texto: 'Descartados' },
]

// Intereses de mora: la tarea los propone cada hora; nada se cobra hasta que
// alguien los aprueba (docs/plan-fase10-mora-entrega.md, D5).
export function InteresesPage() {
  const usuario = useUsuario()
  const gestiona = gestionaEnCuenta(usuario, 'cartera:gestionar')
  const [params, setParams] = useSearchParams()
  const estado = pestanas.find((p) => p.valor === params.get('estado'))?.valor ?? 'propuesto'
  const pagina = Math.max(1, Number(params.get('pagina')) || 1)
  const consulta = useIntereses(estado, pagina)
  const [elegidos, setElegidos] = useState<number[]>([])
  const aprobarVarios = useAprobarIntereses()
  const calcular = useCalcularMora()
  const filas = consulta.data?.filas ?? []
  const porAprobar = estado === 'propuesto'
  const totalElegido = filas.filter((f) => elegidos.includes(f.id)).reduce((s, f) => s + f.valor, 0)

  const acciones = gestiona && (
    <Boton variante="secundario" cargando={calcular.isPending} onClick={() => calcular.mutate()}>
      Recalcular ahora
    </Boton>
  )

  return (
    <>
      <PageHeader titulo="Intereses de mora" icono={Percent} acciones={acciones} />
      <p className="mb-4 max-w-3xl text-sm text-zinc-600">
        Se calculan solos sobre las cuentas vencidas, con la tasa de cada sucursal y nunca por encima de la usura. Revisa y
        aprueba: con factura electrónica sale una nota débito; sin factura, el interés se suma a la misma cuenta.{' '}
        <Link to="/cartera" className="font-medium text-zinc-900 underline">
          Volver a cartera
        </Link>
      </p>
      {calcular.isSuccess && (
        <div className="mb-4">
          <Alerta tipo="info">
            Listo: {calcular.data.propuestas} cuentas con intereses por aprobar
            {calcular.data.bonos_perdidos > 0 && ` y ${calcular.data.bonos_perdidos} bonos perdidos por mora`}.
          </Alerta>
        </div>
      )}
      {consulta.isError && (
        <div className="mb-4">
          <Alerta tipo="error">No pudimos cargar los intereses. {consulta.error.message}</Alerta>
        </div>
      )}
      {aprobarVarios.isError && (
        <div className="mb-4">
          <Alerta tipo="error">{aprobarVarios.error.message}</Alerta>
        </div>
      )}
      {aprobarVarios.data?.error && (
        <div className="mb-4">
          <Alerta tipo="error">
            Se aprobaron {aprobarVarios.data.aprobados.length} y se detuvo: {aprobarVarios.data.error}
          </Alerta>
        </div>
      )}

      <Tarjeta className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-zinc-200 px-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
          <nav className="-mb-px flex gap-1 overflow-x-auto" aria-label="Filtrar intereses">
            {pestanas.map((p) => (
              <button
                key={p.valor}
                onClick={() => {
                  setElegidos([])
                  setParams({ estado: p.valor })
                }}
                aria-current={p.valor === estado ? 'page' : undefined}
                className={`shrink-0 rounded-t-md border-b-2 px-3 py-2 text-sm ${
                  p.valor === estado ? 'border-tinta font-semibold text-zinc-900' : 'border-transparent text-zinc-600 hover:text-zinc-900'
                }`}
              >
                {p.texto}
              </button>
            ))}
          </nav>
          {porAprobar && gestiona && elegidos.length > 0 && (
            <div className="mb-2 flex items-center gap-3 text-sm">
              <span className="text-zinc-600">
                {elegidos.length} elegidos · <span className="font-semibold tabular-nums">{formatoCOP(totalElegido)}</span>
              </span>
              <Boton cargando={aprobarVarios.isPending} onClick={() => aprobarVarios.mutate(elegidos, { onSettled: () => setElegidos([]) })}>
                Aprobar elegidos
              </Boton>
            </div>
          )}
        </div>

        {consulta.isPending && <p className="px-4 py-10 text-center text-sm text-zinc-500">Cargando…</p>}
        {consulta.data && filas.length === 0 && (
          <div className="px-6 py-12 text-center">
            <Percent className="mx-auto size-6 text-zinc-400" aria-hidden="true" />
            <p className="mt-2 text-sm font-semibold text-zinc-900">{porAprobar ? 'No hay intereses por aprobar' : 'Nada por aquí todavía'}</p>
            <p className="mt-1 text-sm text-zinc-600">
              {porAprobar
                ? 'Aparecen cuando una cuenta vence y la sucursal cobra mora (Sucursales → Mora y entregas).'
                : 'Los intereses que apruebes o descartes quedan aquí.'}
            </p>
          </div>
        )}
        {filas.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-50 text-xs text-zinc-600">
                <tr>
                  {porAprobar && gestiona && (
                    <th scope="col" className="w-10 px-4 py-2.5">
                      <input
                        type="checkbox"
                        aria-label="Elegir todos"
                        checked={elegidos.length === filas.length}
                        onChange={(e) => setElegidos(e.target.checked ? filas.map((f) => f.id) : [])}
                      />
                    </th>
                  )}
                  <th scope="col" className="px-4 py-2.5 font-medium">Ferretería</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Cuenta</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Periodo</th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">Saldo</th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">Tasa</th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">Intereses</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {filas.map((f) => (
                  <Fila
                    key={f.id}
                    f={f}
                    gestiona={gestiona}
                    elegido={elegidos.includes(f.id)}
                    alElegir={(v) => setElegidos((e) => (v ? [...e, f.id] : e.filter((x) => x !== f.id)))}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {consulta.data && consulta.data.total > consulta.data.filas.length && (
          <div className="flex items-center justify-between border-t border-zinc-200 px-4 py-2 text-sm">
            <Boton variante="texto" disabled={pagina <= 1} onClick={() => setParams({ estado, pagina: String(pagina - 1) })}>
              Anterior
            </Boton>
            <span className="text-zinc-600">Página {pagina}</span>
            <Boton
              variante="texto"
              disabled={pagina * 50 >= consulta.data.total}
              onClick={() => setParams({ estado, pagina: String(pagina + 1) })}
            >
              Siguiente
            </Boton>
          </div>
        )}
      </Tarjeta>
    </>
  )
}

function Fila({
  f,
  gestiona,
  elegido,
  alElegir,
}: {
  f: InteresMora
  gestiona: boolean
  elegido: boolean
  alElegir: (v: boolean) => void
}) {
  const aprobar = useAprobarInteres()
  const descartar = useDescartarInteres()
  const [descartando, setDescartando] = useState(false)
  const [motivo, setMotivo] = useState('')
  const porAprobar = f.estado === 'propuesto'

  return (
    <>
      <tr className="align-top">
        {porAprobar && gestiona && (
          <td className="px-4 py-3">
            <input type="checkbox" aria-label={`Elegir ${f.cliente}`} checked={elegido} onChange={(e) => alElegir(e.target.checked)} />
          </td>
        )}
        <td className="px-4 py-3">
          <Link to={`/cartera/clientes/${f.cliente_id}`} className="font-medium text-zinc-900 hover:underline">
            {f.cliente}
          </Link>
          <p className="text-xs text-zinc-500">{f.sucursal}</p>
        </td>
        <td className="px-4 py-3">
          {nombreCuenta(f)}
          {f.vence_en && <p className="text-xs text-zinc-500">Venció el {formatoDia(f.vence_en)}</p>}
        </td>
        <td className="px-4 py-3 whitespace-nowrap">
          {formatoDia(f.desde)} – {formatoDia(f.hasta)}
          <p className="text-xs text-zinc-500">{f.dias} días</p>
        </td>
        <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">{formatoCOP(f.saldo_cuenta)}</td>
        <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">{porcentaje(f.tasa_mensual)}</td>
        <td className="px-4 py-3 text-right font-semibold whitespace-nowrap tabular-nums">{formatoCOP(f.valor)}</td>
        <td className="px-4 py-3 text-right whitespace-nowrap">
          {porAprobar && gestiona && !descartando && (
            <div className="flex justify-end gap-2">
              <Boton variante="secundario" onClick={() => setDescartando(true)}>
                Descartar
              </Boton>
              <Boton cargando={aprobar.isPending} onClick={() => aprobar.mutate(f.id)}>
                Aprobar
              </Boton>
            </div>
          )}
          {f.estado === 'aprobado' &&
            (f.documento_id ? (
              <Link to={`/facturacion/${f.documento_id}`} className="text-sm font-medium text-zinc-900 underline">
                Nota débito {f.documento_numero ?? ''}
              </Link>
            ) : (
              <Insignia tono="verde">Sumado a la cuenta</Insignia>
            ))}
          {f.estado === 'descartado' && <span className="text-xs text-zinc-600">{f.motivo_descarte}</span>}
          {f.resuelto_por && <p className="mt-1 text-xs text-zinc-500">{f.resuelto_por}</p>}
        </td>
      </tr>
      {(descartando || aprobar.isError) && (
        <tr>
          <td colSpan={8} className="bg-zinc-50 px-4 py-3">
            {aprobar.isError && <Alerta tipo="error">{aprobar.error.message}</Alerta>}
            {descartando && (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <Campo
                    etiqueta="¿Por qué no se cobran?"
                    value={motivo}
                    maxLength={500}
                    onChange={(e) => setMotivo(e.target.value)}
                    error={descartar.error?.message}
                  />
                </div>
                <Boton variante="texto" onClick={() => setDescartando(false)}>
                  Cancelar
                </Boton>
                <Boton
                  cargando={descartar.isPending}
                  onClick={() => descartar.mutate({ id: f.id, motivo }, { onSuccess: () => setDescartando(false) })}
                >
                  Descartar intereses
                </Boton>
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  )
}
