import { useState } from 'react'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import { useAsignarVendedor, useCambiarVendedorPedido, useVendedores } from '@/features/vendedores/api'

const claseSelect = 'rounded-md border border-zinc-300 px-2 py-1 text-sm'

// El vendedor asignado al cliente en una sucursal (informe de ventas por vendedor).
export function VendedorDelCliente({ clienteId, sucursalId, vendedorId, vendedor }: { clienteId: number; sucursalId: number; vendedorId: number | null; vendedor: string | null }) {
  const usuario = useUsuario()
  const puedeEditar = gestionaEnCuenta(usuario, 'clientes:administrar')
  const [editando, setEditando] = useState(false)
  const vendedores = useVendedores(editando)
  const asignar = useAsignarVendedor(clienteId)
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-zinc-100 px-4 py-3 text-sm">
      <span className="text-zinc-500">Vendedor:</span>
      {editando ? (
        <select
          autoFocus
          defaultValue={vendedorId ?? ''}
          disabled={asignar.isPending}
          onChange={(e) =>
            asignar.mutate({ sucursal_id: sucursalId, vendedor_id: e.target.value ? Number(e.target.value) : null }, { onSuccess: () => setEditando(false) })
          }
          aria-label="Vendedor del cliente"
          className={claseSelect}
        >
          <option value="">Sin vendedor</option>
          {(vendedores.data?.items ?? [])
            .filter((v) => v.activo || v.id === vendedorId)
            .map((v) => (
              <option key={v.id} value={v.id}>
                {v.nombre}
              </option>
            ))}
        </select>
      ) : (
        <span>{vendedor ?? 'Sin asignar'}</span>
      )}
      {puedeEditar && !editando && (
        <button onClick={() => setEditando(true)} className="text-xs font-medium text-zinc-600 hover:underline">
          Cambiar
        </button>
      )}
      {asignar.isError && <span className="text-xs text-red-600">{asignar.error.message}</span>}
    </div>
  )
}

// El vendedor de un pedido: se copia al confirmar y se puede corregir.
export function VendedorDelPedido({ subpedidoId, vendedor }: { subpedidoId: number; vendedor: { id: number; nombre: string } | null }) {
  const usuario = useUsuario()
  const puedeEditar = gestionaEnCuenta(usuario, 'pedidos:gestionar')
  const [editando, setEditando] = useState(false)
  const vendedores = useVendedores(editando)
  const cambiar = useCambiarVendedorPedido(subpedidoId)
  if (!vendedor && !puedeEditar) return null
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      Vendedor:{' '}
      {editando ? (
        <select
          autoFocus
          defaultValue={vendedor?.id ?? ''}
          disabled={cambiar.isPending}
          onChange={(e) => cambiar.mutate(e.target.value ? Number(e.target.value) : null, { onSuccess: () => setEditando(false) })}
          aria-label="Vendedor del pedido"
          className={claseSelect}
        >
          <option value="">Sin vendedor</option>
          {(vendedores.data?.items ?? [])
            .filter((v) => v.activo || v.id === vendedor?.id)
            .map((v) => (
              <option key={v.id} value={v.id}>
                {v.nombre}
              </option>
            ))}
        </select>
      ) : (
        <span className="text-zinc-800">{vendedor?.nombre ?? 'sin asignar'}</span>
      )}
      {puedeEditar && !editando && (
        <button onClick={() => setEditando(true)} className="font-medium hover:underline">
          cambiar
        </button>
      )}
    </div>
  )
}
