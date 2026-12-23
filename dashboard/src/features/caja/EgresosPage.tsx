import { useState } from 'react'
import { ArrowLeft, Paperclip, Plus, ReceiptText, Tags } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Insignia } from '@/components/ui/Insignia'
import { Selector } from '@/components/ui/Selector'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import { useCategoriasEgreso, useEgresos, useGuardarCategoria, type CategoriaEgreso } from '@/features/caja/api'
import { formatoDia } from '@/features/cartera/textos'
import { formatoCOP } from '@/lib/formato'

// Egresos de la sucursal, con su categoría y si son deducibles (caja:ver).
export function EgresosPage() {
  const usuario = useUsuario()
  const [params, setParams] = useSearchParams()
  const categorias = useCategoriasEgreso()
  const f = {
    categoria: Number(params.get('categoria')) || undefined,
    deducible: (params.get('deducible') || undefined) as 'si' | 'no' | undefined,
    pagina: Number(params.get('pagina')) || 1,
  }
  const consulta = useEgresos(f)
  const d = consulta.data
  const [editarCategorias, setEditarCategorias] = useState(false)
  const gestiona = gestionaEnCuenta(usuario, 'caja:gestionar')
  const poner = (clave: string, valor: string) =>
    setParams((p) => {
      if (valor) p.set(clave, valor)
      else p.delete(clave)
      p.delete('pagina')
      return p
    })

  return (
    <>
      <Link to="/caja" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
        <ArrowLeft className="size-4" aria-hidden="true" /> Caja
      </Link>
      <PageHeader
        titulo="Egresos"
        icono={ReceiptText}
        acciones={
          <>
            {gestiona && (
              <button
                onClick={() => setEditarCategorias((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-2 text-sm font-medium text-zinc-800 shadow-xs hover:bg-zinc-50"
              >
                <Tags className="size-4" aria-hidden="true" /> Categorías
              </button>
            )}
            <Link
              to="/caja/egresos/nuevo"
              className="inline-flex items-center gap-1.5 rounded-lg bg-tinta px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-tinta-hover"
            >
              <Plus className="size-4" aria-hidden="true" /> Registrar egreso
            </Link>
          </>
        }
      />
      {editarCategorias && categorias.data && <Categorias items={categorias.data.items} />}
      {consulta.isError && <Alerta tipo="error">No pudimos cargar los egresos. {consulta.error.message}</Alerta>}
      <Tarjeta className="overflow-hidden">
        <div className="grid gap-3 border-b border-zinc-200 p-3 sm:grid-cols-3">
          <Selector etiqueta="Categoría" value={f.categoria ?? ''} onChange={(e) => poner('categoria', e.target.value)}>
            <option value="">Todas</option>
            {categorias.data?.items.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </Selector>
          <Selector etiqueta="Deducible" value={f.deducible ?? ''} onChange={(e) => poner('deducible', e.target.value)}>
            <option value="">Todos</option>
            <option value="si">Deducibles</option>
            <option value="no">No deducibles</option>
          </Selector>
        </div>
        {!d ? (
          <div className="h-40 animate-pulse" aria-label="Cargando" />
        ) : d.filas.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-zinc-600">Sin egresos con estos filtros.</p>
        ) : (
          <ul className="divide-y divide-zinc-100">
            {d.filas.map((e) => (
              <li key={e.id}>
                <Link to={`/caja/egresos/${e.id}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-zinc-50">
                  <span className="min-w-0">
                    <span className="font-medium">{e.concepto}</span>
                    <span className="block text-xs text-zinc-500">
                      {formatoDia(e.fecha)} · {e.categoria} · {e.beneficiario} · {e.medio === 'efectivo' ? 'Caja' : 'Transferencia'}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    {e.con_soporte && <Paperclip className="size-4 text-zinc-500" aria-label="Con soporte" />}
                    {e.deducible && <Insignia tono="verde">Deducible</Insignia>}
                    {e.anulado ? <Insignia tono="rojo">Anulado</Insignia> : <span className="tabular-nums">{formatoCOP(e.valor)}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {d && d.total > 50 && (
          <div className="flex justify-between border-t border-zinc-200 px-4 py-2 text-sm">
            <button disabled={f.pagina <= 1} onClick={() => setParams((p) => (p.set('pagina', String(f.pagina - 1)), p))} className="disabled:opacity-40">
              Anteriores
            </button>
            <button disabled={f.pagina * 50 >= d.total} onClick={() => setParams((p) => (p.set('pagina', String(f.pagina + 1)), p))} className="disabled:opacity-40">
              Siguientes
            </button>
          </div>
        )}
      </Tarjeta>
    </>
  )
}

// Categorías de la cuenta: se agregan, se renombran y se desactivan (no se borran).
function Categorias({ items }: { items: CategoriaEgreso[] }) {
  const crear = useGuardarCategoria()
  const [nombre, setNombre] = useState('')
  return (
    <Tarjeta className="mb-4 p-4 text-sm">
      <h2 className="mb-3 font-semibold">Categorías de egreso</h2>
      <ul className="mb-3 flex flex-col gap-1.5">
        {items.map((c) => (
          <Categoria key={c.id} c={c} />
        ))}
      </ul>
      <div className="flex gap-2">
        <input
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          maxLength={60}
          placeholder="Nueva categoría"
          aria-label="Nueva categoría"
          className="w-full max-w-xs rounded-md border border-zinc-300 px-3 py-2"
        />
        <Boton cargando={crear.isPending} onClick={() => crear.mutate({ nombre, activa: true }, { onSuccess: () => setNombre('') })}>
          Agregar
        </Boton>
      </div>
      {crear.isError && <p className="mt-2 text-red-700">{crear.error.message}</p>}
    </Tarjeta>
  )
}

function Categoria({ c }: { c: CategoriaEgreso }) {
  const guardar = useGuardarCategoria(c.id)
  return (
    <li className="flex items-center justify-between gap-3">
      <span className={c.activa ? '' : 'text-zinc-400 line-through'}>{c.nombre}</span>
      <button
        disabled={guardar.isPending}
        onClick={() => guardar.mutate({ nombre: c.nombre, activa: !c.activa })}
        className="text-xs font-medium text-zinc-600 hover:underline"
      >
        {c.activa ? 'Desactivar' : 'Activar'}
      </button>
    </li>
  )
}
