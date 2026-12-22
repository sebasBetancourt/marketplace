import { useState } from 'react'
import { BadgeDollarSign, Plus } from 'lucide-react'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { Insignia } from '@/components/ui/Insignia'
import { Selector } from '@/components/ui/Selector'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import { useUsuarios } from '@/features/usuarios/api'
import { useGuardarVendedor, useVendedores, type Vendedor } from '@/features/vendedores/api'
import { esErrorApi } from '@/lib/api/errores'

// Vendedores (fase 9): a quién se le atribuyen las ventas. Se asignan a cada
// cliente en su ficha; el pedido copia el suyo al confirmarse, o el de quien
// lo confirma si está enlazado a un usuario.
export function VendedoresPage() {
  const usuario = useUsuario()
  const puedeEditar = gestionaEnCuenta(usuario, 'clientes:administrar')
  const consulta = useVendedores()
  const [editando, setEditando] = useState<Vendedor | 'nuevo' | null>(null)
  const items = consulta.data?.items

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        titulo="Vendedores"
        icono={BadgeDollarSign}
        acciones={
          puedeEditar &&
          editando === null && (
            <Boton onClick={() => setEditando('nuevo')}>
              <Plus className="mr-1 size-4" aria-hidden="true" /> Agregar vendedor
            </Boton>
          )
        }
      />
      {consulta.isError && <Alerta tipo="error">No pudimos cargar los vendedores. {consulta.error.message}</Alerta>}
      {editando !== null && (
        <Tarjeta className="mb-4 p-4">
          <Formulario vendedor={editando === 'nuevo' ? undefined : editando} alTerminar={() => setEditando(null)} />
        </Tarjeta>
      )}
      {!items ? (
        <div className="h-40 animate-pulse rounded-xl bg-white" aria-label="Cargando" />
      ) : items.length === 0 ? (
        editando === null && (
          <EstadoVacio
            icono={BadgeDollarSign}
            titulo="Sin vendedores"
            descripcion="Agrega a tus vendedores para asignarlos a los clientes y ver el informe de ventas por vendedor."
          />
        )
      ) : (
        <Tarjeta className="overflow-hidden">
          <ul className="divide-y divide-zinc-100">
            {items.map((v) => (
              <li key={v.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <span className="min-w-0">
                  <span className="flex items-center gap-2 font-medium">
                    {v.nombre}
                    {!v.activo && <Insignia tono="gris">Inactivo</Insignia>}
                  </span>
                  <span className="block text-xs text-zinc-500">
                    {v.clientes === 1 ? '1 cliente' : `${v.clientes} clientes`}
                    {v.usuario && ` · usa el panel como ${v.usuario}`}
                    {v.telefono && ` · ${v.telefono}`}
                  </span>
                </span>
                {puedeEditar && (
                  <button onClick={() => setEditando(v)} className="text-xs font-medium text-zinc-600 hover:underline">
                    Editar
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Tarjeta>
      )}
    </div>
  )
}

function Formulario({ vendedor, alTerminar }: { vendedor?: Vendedor; alTerminar: () => void }) {
  const guardar = useGuardarVendedor(vendedor?.id)
  const usuarios = useUsuarios({ activo: true })
  const [v, setV] = useState({
    nombre: vendedor?.nombre ?? '',
    telefono: vendedor?.telefono ?? '',
    usuario_id: vendedor?.usuario_id ?? null,
    activo: vendedor?.activo ?? true,
  })
  const [error, setError] = useState<{ campo?: string; mensaje: string } | null>(null)
  const equipo = (usuarios.data?.items ?? []).filter((u) => u.rol !== 'cliente')
  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo etiqueta="Nombre" value={v.nombre} onChange={(e) => setV({ ...v, nombre: e.target.value })} maxLength={120} error={error?.campo === 'nombre' ? error.mensaje : undefined} autoFocus />
        <Campo etiqueta="Teléfono (opcional)" type="tel" value={v.telefono} onChange={(e) => setV({ ...v, telefono: e.target.value })} error={error?.campo === 'telefono' ? error.mensaje : undefined} />
        <Selector
          etiqueta="Usuario del panel (opcional)"
          ayuda="Sus ventas de mostrador y los pedidos que confirma se le atribuyen."
          value={v.usuario_id ?? ''}
          onChange={(e) => setV({ ...v, usuario_id: e.target.value ? Number(e.target.value) : null })}
          error={error?.campo === 'usuario_id' ? error.mensaje : undefined}
        >
          <option value="">No usa el panel</option>
          {equipo.map((u) => (
            <option key={u.id} value={u.id}>
              {u.nombre}
            </option>
          ))}
        </Selector>
      </div>
      {vendedor && (
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={v.activo} onChange={(e) => setV({ ...v, activo: e.target.checked })} className="size-4 accent-tinta" />
          Activo
        </label>
      )}
      {error && !error.campo && <Alerta tipo="error">{error.mensaje}</Alerta>}
      <div className="flex gap-2">
        <Boton
          cargando={guardar.isPending}
          onClick={() =>
            guardar.mutate(v, {
              onSuccess: alTerminar,
              onError: (err) => setError({ campo: esErrorApi(err) ? err.campo : undefined, mensaje: err.message }),
            })
          }
        >
          {vendedor ? 'Guardar' : 'Agregar'}
        </Boton>
        <Boton variante="secundario" onClick={alTerminar}>
          Cancelar
        </Boton>
      </div>
    </div>
  )
}
