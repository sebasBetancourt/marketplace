import { useState } from 'react'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta, puede } from '@/features/auth/permisos'
import { aCentesimas, deCentesimas, porcentaje, useFijarTasaMoraCliente, useTasaMoraCliente } from '@/features/mora/api'

// Interés de mora propio de un cliente en una sucursal (sin él, el de la sucursal).
export function TasaMoraDelCliente({ clienteId, sucursalId }: { clienteId: number; sucursalId: number }) {
  const usuario = useUsuario()
  const ve = usuario.proveedor_id !== null && puede(usuario, 'cartera:ver')
  const consulta = useTasaMoraCliente(clienteId, ve ? sucursalId : undefined)
  const fijar = useFijarTasaMoraCliente(clienteId)
  const [editando, setEditando] = useState(false)
  const [texto, setTexto] = useState('')
  const t = consulta.data
  if (!ve || !t) return null

  function guardar(tasa: number | null) {
    fijar.mutate({ sucursal_id: sucursalId, tasa }, { onSuccess: () => setEditando(false) })
  }

  return (
    <div className="border-t border-zinc-100 px-4 py-3">
      <p className="text-xs text-zinc-500">Interés de mora</p>
      {!editando ? (
        <>
          <p>
            {t.tasa_aplicable > 0 ? `${porcentaje(t.tasa_aplicable)} mensual` : 'No cobra intereses'}
            {t.tasa_propia === null && t.tasa_sucursal > 0 && <span className="text-zinc-500"> (el de la sucursal)</span>}
            {t.tasa_propia !== null && <span className="text-zinc-500"> (propio de este cliente)</span>}
          </p>
          {gestionaEnCuenta(usuario, 'cartera:gestionar') && (
            <div className="-ml-3.5 flex gap-1">
              <Boton
                variante="texto"
                onClick={() => {
                  setTexto(t.tasa_propia !== null ? deCentesimas(t.tasa_propia) : '')
                  setEditando(true)
                }}
              >
                Cambiar
              </Boton>
              {t.tasa_propia !== null && (
                <Boton variante="texto" cargando={fijar.isPending} onClick={() => guardar(null)}>
                  Usar el de la sucursal
                </Boton>
              )}
            </div>
          )}
        </>
      ) : (
        <div className="mt-1 flex flex-col gap-2">
          <Campo
            etiqueta="% mensual para este cliente"
            inputMode="decimal"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            ayuda="0 para no cobrarle. Nunca puede superar la usura."
            error={fijar.error?.message}
          />
          <div className="flex gap-2">
            <Boton
              cargando={fijar.isPending}
              onClick={() => {
                const c = aCentesimas(texto)
                if (c !== null) guardar(c)
              }}
            >
              Guardar
            </Boton>
            <Boton variante="texto" onClick={() => setEditando(false)}>
              Cancelar
            </Boton>
          </div>
        </div>
      )}
    </div>
  )
}
