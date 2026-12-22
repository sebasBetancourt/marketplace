import { useState } from 'react'
import { Search, UserPlus } from 'lucide-react'
import { Link } from 'react-router'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { useUsuario } from '@/features/auth/contexto'
import { puede } from '@/features/auth/permisos'
import { useCliente, useClientes, useCrearCliente } from '@/features/clientes/api'
import { CamposCliente } from '@/features/clientes/CamposCliente'
import { TarjetaFiscal } from '@/features/clientes/TarjetaFiscal'
import { clienteVacio, type ErroresCliente, type ValoresCliente } from '@/features/clientes/valores'
import { esErrorApi } from '@/lib/api/errores'

// El cliente de una factura (D8): se busca entre los de la sucursal o se
// registra ahí mismo, y se completan sus datos fiscales sin salir.
export function ClienteFactura({
  clienteId,
  onCambiar,
  sucursalId,
}: {
  clienteId: number | null
  onCambiar: (id: number | null) => void
  sucursalId?: number
}) {
  const [nuevo, setNuevo] = useState(false)
  if (clienteId) return <ClienteElegido id={clienteId} onQuitar={() => onCambiar(null)} />
  if (nuevo) return <ClienteNuevo sucursalId={sucursalId} onCreado={(id) => (setNuevo(false), onCambiar(id))} onCancelar={() => setNuevo(false)} />
  return <BuscarCliente onElegir={onCambiar} onNuevo={() => setNuevo(true)} />
}

function BuscarCliente({ onElegir, onNuevo }: { onElegir: (id: number) => void; onNuevo: () => void }) {
  const [q, setQ] = useState('')
  const clientes = useClientes({ q: q.trim() || undefined })
  const opciones = q.trim() ? (clientes.data?.items ?? []).slice(0, 8) : []
  return (
    <div className="flex flex-col gap-2 text-sm">
      <label className="flex items-center gap-2 rounded-lg border border-zinc-300 px-2.5 py-2 focus-within:border-marca-texto focus-within:ring-2 focus-within:ring-marca/50">
        <Search className="size-4 text-zinc-500" aria-hidden="true" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar cliente por nombre o NIT" aria-label="Buscar cliente" className="w-full bg-transparent outline-none" />
      </label>
      {opciones.length > 0 && (
        <ul className="divide-y divide-zinc-100 rounded-lg border border-zinc-200">
          {opciones.map((c) => (
            <li key={c.id}>
              <button onClick={() => onElegir(c.id)} className="w-full px-3 py-2 text-left hover:bg-zinc-50">
                {c.razon_social}
                {c.nit && <span className="text-xs text-zinc-500"> · {c.nit}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {q.trim() && clientes.isSuccess && opciones.length === 0 && <p className="text-zinc-600">Ningún cliente coincide.</p>}
      <button onClick={onNuevo} className="inline-flex w-fit items-center gap-1.5 font-medium text-zinc-700 hover:underline">
        <UserPlus className="size-4" aria-hidden="true" /> Registrar un cliente nuevo
      </button>
    </div>
  )
}

function ClienteNuevo({ sucursalId, onCreado, onCancelar }: { sucursalId?: number; onCreado: (id: number) => void; onCancelar: () => void }) {
  const crear = useCrearCliente()
  const [v, setV] = useState<ValoresCliente>(clienteVacio)
  const [autorizado, setAutorizado] = useState(false)
  const [errores, setErrores] = useState<ErroresCliente & { autorizado?: string; general?: string }>({})
  return (
    <div className="flex flex-col gap-3 text-sm">
      <CamposCliente valores={v} errores={errores} cambiar={(campo, valor) => setV((x) => ({ ...x, [campo]: valor }))} />
      <label className="flex items-start gap-2">
        <input type="checkbox" checked={autorizado} onChange={(e) => setAutorizado(e.target.checked)} className="mt-0.5 size-4 accent-tinta" />
        <span>El cliente autorizó el tratamiento de sus datos (Ley 1581).</span>
      </label>
      {errores.autorizado && <p className="text-xs text-red-600">{errores.autorizado}</p>}
      {errores.general && <Alerta tipo="error">{errores.general}</Alerta>}
      <div className="flex gap-2">
        <Boton
          cargando={crear.isPending}
          onClick={() =>
            crear.mutate(
              { ...v, autorizado, sucursal_id: sucursalId },
              {
                onSuccess: (r) => onCreado(r.cliente.id),
                onError: (err) => setErrores(esErrorApi(err) && err.campo ? { [err.campo]: err.message } : { general: err.message }),
              },
            )
          }
        >
          Registrar cliente
        </Boton>
        <Boton variante="secundario" onClick={onCancelar}>
          Cancelar
        </Boton>
      </div>
    </div>
  )
}

function ClienteElegido({ id, onQuitar }: { id: number; onQuitar: () => void }) {
  const usuario = useUsuario()
  const cliente = useCliente(id)
  const c = cliente.data
  if (!c) return <div className="h-16 animate-pulse rounded-lg bg-zinc-100" aria-label="Cargando cliente" />
  return (
    <div className="flex flex-col gap-2 text-sm">
      <div className="flex items-center justify-between gap-2">
        <Link to={`/clientes/${c.id}`} className="font-semibold hover:underline">
          {c.razon_social}
        </Link>
        <button onClick={onQuitar} className="text-xs font-medium text-zinc-600 hover:underline">
          Cambiar
        </button>
      </div>
      {!c.fiscal.completo && (
        <>
          <Alerta tipo="aviso">Para facturar le faltan datos fiscales. Complétalos aquí.</Alerta>
          <TarjetaFiscal cliente={c} puedeEditar={puede(usuario, 'clientes:administrar')} />
        </>
      )}
    </div>
  )
}
