import { useMiDistribuidora } from '@/features/proveedores/api'

// Si la distribuidora está suspendida, se lo decimos en todas las pantallas:
// sus productos no se ven en la tienda y no recibe pedidos nuevos.
export function AvisoSuspension() {
  const { data } = useMiDistribuidora()
  if (data?.estado !== 'suspendido') return null
  return (
    <div role="status" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
      <p className="font-semibold">Tu distribuidora está suspendida</p>
      <p>
        Tus productos no aparecen en la tienda y no recibes pedidos nuevos. Los pedidos que ya tienes siguen activos.
        {data.suspension?.motivo && ` Motivo: ${data.suspension.motivo}.`} Escríbele a S.T.A.R para resolverlo.
      </p>
    </div>
  )
}
