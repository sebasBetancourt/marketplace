import { useState } from 'react'
import { ArrowLeft, Paperclip, ReceiptText } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { Selector } from '@/components/ui/Selector'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta, puede } from '@/features/auth/permisos'
import { useAnularEgreso, useCategoriasEgreso, useCrearEgreso, useEgreso, useSucursalCaja } from '@/features/caja/api'
import { soloPesos } from '@/features/caja/textos'
import { useCuentasBancarias } from '@/features/cartera/api'
import { formatoDia } from '@/features/cartera/textos'
import { esErrorApi } from '@/lib/api/errores'
import { formatoFechaHora } from '@/lib/fecha'
import { formatoCOP, formatoMiles } from '@/lib/formato'

// Registrar un egreso (D13): lo registra cualquiera con Mostrador o Caja, con su
// soporte (foto o PDF). En efectivo sale del turno abierto.
export function NuevoEgresoPage() {
  const navigate = useNavigate()
  const usuario = useUsuario()
  const crear = useCrearEgreso()
  const categorias = useCategoriasEgreso()
  const bancarias = useCuentasBancarias()
  const { id: sucursalId } = useSucursalCaja()
  const cuentas = (bancarias.data?.items ?? []).filter((c) => c.activa && (c.sucursal_id === null || c.sucursal_id === sucursalId))
  const [v, setV] = useState({
    valor: null as number | null,
    medio: 'efectivo' as 'efectivo' | 'transferencia',
    cuenta: '',
    categoria: '',
    deducible: false,
    beneficiario: '',
    documento: '',
    concepto: '',
    fecha: '',
  })
  const [soporte, setSoporte] = useState<File | null>(null)
  const campo = crear.isError && esErrorApi(crear.error) ? crear.error.campo : undefined
  const errorDe = (c: string) => (campo === c ? crear.error?.message : undefined)

  function enviar(e: React.FormEvent) {
    e.preventDefault()
    crear.mutate(
      {
        datos: {
          sucursal_id: sucursalId ?? null,
          valor: v.valor ?? 0,
          medio: v.medio,
          cuenta_bancaria_id: v.medio === 'transferencia' ? Number(v.cuenta) || null : null,
          categoria_id: Number(v.categoria),
          deducible: v.deducible,
          beneficiario: v.beneficiario,
          beneficiario_documento: v.documento,
          concepto: v.concepto,
          fecha: v.fecha || undefined,
        },
        soporte,
      },
      { onSuccess: (eg) => navigate(puede(usuario, 'caja:ver') ? `/caja/egresos/${eg.id}` : '/caja', { replace: true }) },
    )
  }

  return (
    <form onSubmit={enviar} className="mx-auto max-w-xl">
      <Link to="/caja" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
        <ArrowLeft className="size-4" aria-hidden="true" /> Caja
      </Link>
      <PageHeader
        titulo="Registrar egreso"
        icono={ReceiptText}
        acciones={
          <Boton type="submit" cargando={crear.isPending}>
            Guardar
          </Boton>
        }
      />
      {crear.isError && !campo && (
        <div className="mb-3">
          <Alerta tipo="error">{crear.error.message}</Alerta>
        </div>
      )}
      <Tarjeta className="flex flex-col gap-4 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium text-zinc-800">Valor</span>
            <span className="flex items-center rounded-md border border-zinc-300 bg-white px-2 focus-within:border-marca-texto focus-within:ring-2 focus-within:ring-marca/50">
              <span className="text-zinc-500">$</span>
              <input
                inputMode="numeric"
                value={v.valor === null ? '' : formatoMiles(v.valor)}
                onChange={(e) => setV({ ...v, valor: soloPesos(e.target.value) })}
                aria-label="Valor"
                className="w-full bg-transparent py-2 pl-1 tabular-nums outline-none"
              />
            </span>
            {errorDe('valor') && <span className="text-xs text-red-600">{errorDe('valor')}</span>}
          </label>
          <Campo etiqueta="Fecha (opcional)" type="date" value={v.fecha} onChange={(e) => setV({ ...v, fecha: e.target.value })} ayuda="Vacía = hoy" error={errorDe('fecha')} />
        </div>
        <Selector etiqueta="Categoría" value={v.categoria} onChange={(e) => setV({ ...v, categoria: e.target.value })} error={errorDe('categoria_id')}>
          <option value="">Elige la categoría</option>
          {categorias.data?.items
            .filter((c) => c.activa)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
        </Selector>
        <Campo etiqueta="Concepto" value={v.concepto} onChange={(e) => setV({ ...v, concepto: e.target.value })} maxLength={200} error={errorDe('concepto')} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo etiqueta="A quién se le pagó" value={v.beneficiario} onChange={(e) => setV({ ...v, beneficiario: e.target.value })} maxLength={120} error={errorDe('beneficiario')} />
          <Campo etiqueta="NIT o cédula (opcional)" value={v.documento} onChange={(e) => setV({ ...v, documento: e.target.value })} maxLength={20} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Selector etiqueta="Sale de" value={v.medio} onChange={(e) => setV({ ...v, medio: e.target.value as 'efectivo' | 'transferencia' })}>
            <option value="efectivo">La caja (efectivo)</option>
            <option value="transferencia">Una cuenta bancaria</option>
          </Selector>
          {v.medio === 'transferencia' && (
            <Selector etiqueta="Cuenta" value={v.cuenta} onChange={(e) => setV({ ...v, cuenta: e.target.value })} error={errorDe('cuenta_bancaria_id')}>
              <option value="">Elige la cuenta</option>
              {cuentas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.banco} {c.numero.slice(-4).padStart(8, '*')}
                </option>
              ))}
            </Selector>
          )}
        </div>
        {(campo === 'caja' || campo === 'valor') && v.medio === 'efectivo' && errorDe(campo) && <Alerta tipo="error">{errorDe(campo)}</Alerta>}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={v.deducible} onChange={(e) => setV({ ...v, deducible: e.target.checked })} className="size-4" />
          Deducible (tiene factura o soporte a nombre de la distribuidora)
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-zinc-800">Soporte (foto o PDF, opcional)</span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            capture="environment"
            onChange={(e) => setSoporte(e.target.files?.[0] ?? null)}
            className="text-sm"
          />
          <span className="text-xs text-zinc-500">Hasta 10 MB. Solo lo ven quienes tienen el permiso de Caja.</span>
          {errorDe('soporte') && <span className="text-xs text-red-600">{errorDe('soporte')}</span>}
        </label>
      </Tarjeta>
    </form>
  )
}

export function EgresoPage() {
  const { id } = useParams()
  const consulta = useEgreso(Number(id))
  const usuario = useUsuario()
  const e = consulta.data

  if (consulta.isError) {
    return esErrorApi(consulta.error, 404) ? (
      <EstadoVacio icono={ReceiptText} titulo="No encontramos este egreso" descripcion="Puede que sea de otra sucursal." />
    ) : (
      <Alerta tipo="error">No pudimos cargar el egreso. {consulta.error.message}</Alerta>
    )
  }
  if (!e) return <div className="h-64 animate-pulse rounded-xl bg-white" aria-label="Cargando egreso" />

  return (
    <div className="mx-auto max-w-xl">
      <Link to="/caja/egresos" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
        <ArrowLeft className="size-4" aria-hidden="true" /> Egresos
      </Link>
      <PageHeader titulo={e.concepto} icono={ReceiptText} />
      {e.anulado && (
        <div className="mb-3">
          <Alerta tipo="error">Anulado: {e.motivo_anulacion}</Alerta>
        </div>
      )}
      <Tarjeta className="p-5 text-sm">
        <dl className="grid gap-3 sm:grid-cols-2">
          <Dato t="Valor" v={formatoCOP(e.valor)} />
          <Dato t="Fecha" v={formatoDia(e.fecha)} />
          <Dato t="Categoría" v={`${e.categoria}${e.deducible ? ' · deducible' : ''}`} />
          <Dato t="Salió de" v={e.medio === 'efectivo' ? 'La caja (efectivo)' : (e.cuenta ?? 'Cuenta bancaria')} />
          <Dato t="A quién" v={`${e.beneficiario}${e.beneficiario_documento ? ` · ${e.beneficiario_documento}` : ''}`} />
          <Dato t="Registró" v={`${e.creado_por}, ${formatoFechaHora(e.creado_en)}`} />
        </dl>
        {e.con_soporte ? (
          <a
            href={`/api/caja/egresos/${e.id}/soporte`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-1.5 font-medium shadow-xs hover:bg-zinc-50"
          >
            <Paperclip className="size-4" aria-hidden="true" /> Ver soporte
          </a>
        ) : (
          <p className="mt-4 text-zinc-500">Sin soporte adjunto.</p>
        )}
      </Tarjeta>
      {!e.anulado && gestionaEnCuenta(usuario, 'caja:gestionar') && <Anular id={e.id} />}
    </div>
  )
}

function Dato({ t, v }: { t: string; v: string }) {
  return (
    <div>
      <dt className="text-xs text-zinc-500">{t}</dt>
      <dd>{v}</dd>
    </div>
  )
}

function Anular({ id }: { id: number }) {
  const anular = useAnularEgreso(id)
  const [abierto, setAbierto] = useState(false)
  const [motivo, setMotivo] = useState('')
  if (!abierto) {
    return (
      <Boton variante="texto" className="mt-3 !text-red-700" onClick={() => setAbierto(true)}>
        Anular egreso
      </Boton>
    )
  }
  return (
    <Tarjeta className="mt-3 flex flex-col gap-3 p-4 text-sm">
      <p className="text-zinc-700">El dinero vuelve a donde salió (el efectivo, a la caja abierta).</p>
      <Campo etiqueta="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} />
      {anular.isError && <Alerta tipo="error">{anular.error.message}</Alerta>}
      <div className="flex gap-2">
        <Boton className="!bg-red-700 hover:!bg-red-800" cargando={anular.isPending} onClick={() => anular.mutate(motivo, { onSuccess: () => setAbierto(false) })}>
          Anular egreso
        </Boton>
        <Boton variante="secundario" onClick={() => setAbierto(false)}>
          Cancelar
        </Boton>
      </div>
    </Tarjeta>
  )
}
