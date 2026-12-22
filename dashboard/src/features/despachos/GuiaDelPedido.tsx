import { useState } from 'react'
import { Truck } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { useUsuario } from '@/features/auth/contexto'
import { generaGuias, useGenerarGuia } from '@/features/despachos/api'
import type { SubpedidoPanel } from '@/features/pedidos/api'
import { esErrorApi } from '@/lib/api/errores'
import { formatoFechaHora } from '@/lib/fecha'

// Guía de despacho del subpedido (docs/plan-fase4-despacho.md): con guía, "Despachado el …";
// confirmado y sin guía, el formulario para generarla. No cambia el estado del pedido (D2).
export function GuiaDelPedido({ sub }: { sub: SubpedidoPanel }) {
  const usuario = useUsuario()
  const puedeGenerar = generaGuias(usuario)
  const [abierto, setAbierto] = useState(false)

  if (sub.guia) {
    return (
      <Tarjeta className="p-4 text-sm">
        <h2 className="mb-2 flex items-center gap-1.5 font-semibold">
          <Truck className="size-4" aria-hidden="true" /> Despacho
        </h2>
        <p>
          Despachado el {formatoFechaHora(sub.guia.creado_en)} · <span className="font-medium">{sub.guia.numero}</span>
        </p>
        <p className="text-zinc-600">Despachó {sub.guia.despachador_nombre}</p>
        <Link
          to={`/guias/${sub.guia.id}`}
          className="mt-3 inline-flex items-center rounded-lg border border-zinc-300 px-3 py-1.5 font-medium shadow-xs hover:bg-zinc-50"
        >
          Ver guía
        </Link>
        {sub.estado === 'confirmado' && (
          <p className="mt-3 text-xs text-zinc-500">Cuando la entreguen, marca el pedido como entregado.</p>
        )}
      </Tarjeta>
    )
  }

  if (sub.estado !== 'confirmado' || !puedeGenerar) return null

  return (
    <Tarjeta className="p-4 text-sm">
      <h2 className="mb-2 flex items-center gap-1.5 font-semibold">
        <Truck className="size-4" aria-hidden="true" /> Despacho
      </h2>
      {abierto ? (
        <FormularioGuia subpedidoId={sub.id} onCancelar={() => setAbierto(false)} />
      ) : (
        <>
          <p className="mb-3 text-zinc-600">
            La guía acompaña la mercancía: la firman quien despacha y quien recibe.
          </p>
          <Boton variante="secundario" className="w-full" onClick={() => setAbierto(true)}>
            Generar guía de despacho
          </Boton>
        </>
      )}
    </Tarjeta>
  )
}

// Datos del despachador (D6): el nombre arranca con el del usuario; la firma va en el papel.
export function FormularioGuia({ subpedidoId, onCancelar }: { subpedidoId: number; onCancelar: () => void }) {
  const usuario = useUsuario()
  const generar = useGenerarGuia(subpedidoId)
  const navigate = useNavigate()
  const [nombre, setNombre] = useState(usuario.nombre)
  const [cedula, setCedula] = useState('')
  const [notas, setNotas] = useState('')
  const campo = generar.isError && esErrorApi(generar.error) ? generar.error.campo : undefined

  function enviar(e: React.FormEvent) {
    e.preventDefault()
    generar.mutate(
      { despachador_nombre: nombre.trim(), despachador_cedula: cedula || undefined, notas: notas.trim() || undefined },
      { onSuccess: (g) => navigate(`/guias/${g.id}`, { state: { creada: true } }) },
    )
  }

  return (
    <form onSubmit={enviar} className="flex flex-col gap-3">
      <Campo
        etiqueta="Quién despacha"
        value={nombre}
        onChange={(e) => setNombre(e.target.value)}
        maxLength={120}
        required
        error={campo === 'despachador_nombre' ? generar.error?.message : undefined}
      />
      <Campo
        etiqueta="Cédula (opcional)"
        inputMode="numeric"
        value={cedula}
        onChange={(e) => setCedula(e.target.value.replace(/\D/g, '').slice(0, 15))}
        error={campo === 'despachador_cedula' ? generar.error?.message : undefined}
      />
      <Campo
        etiqueta="Notas para la entrega (opcional)"
        value={notas}
        onChange={(e) => setNotas(e.target.value)}
        maxLength={300}
        error={campo === 'notas' ? generar.error?.message : undefined}
      />
      {generar.isError && !campo && <Alerta tipo="error">{generar.error.message}</Alerta>}
      <p className="text-xs text-zinc-500">
        La guía guarda los datos de hoy: si después cambian el cliente o los precios, anúlala y genera otra.
      </p>
      <div className="flex gap-2">
        <Boton type="submit" cargando={generar.isPending}>
          Generar guía
        </Boton>
        <Boton type="button" variante="texto" onClick={onCancelar}>
          Cancelar
        </Boton>
      </div>
    </form>
  )
}
