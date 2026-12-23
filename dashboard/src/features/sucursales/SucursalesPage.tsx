import { Plus, Warehouse } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Insignia } from '@/components/ui/Insignia'
import { useSucursales } from '@/features/sucursales/api'
import { visibilidades } from '@/features/proveedores/visibilidad'
import { formatoMiles } from '@/lib/formato'

// Configuración → Sucursales (solo el dueño de la cuenta).
export function SucursalesPage() {
  const consulta = useSucursales()
  const navigate = useNavigate()

  const botonCrear = (
    <Link
      to="/sucursales/nueva"
      className="inline-flex items-center gap-1.5 rounded-lg bg-tinta px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-tinta-hover"
    >
      <Plus className="size-4" aria-hidden="true" /> Agregar sucursal
    </Link>
  )

  return (
    <>
      <PageHeader titulo="Sucursales" icono={Warehouse} acciones={botonCrear} />
      {consulta.isError && <Alerta tipo="error">No pudimos cargar las sucursales. {consulta.error.message}</Alerta>}
      {consulta.data && consulta.data.length === 1 && (
        <div className="mb-4">
          <EstadoVacio
            icono={Warehouse}
            titulo="Divide tu negocio en sucursales"
            descripcion="Cada sucursal tiene su propio catálogo, stock, pedidos, clientes y bonos, y en la tienda se ve como un vendedor aparte. Por ejemplo: Ferretería, Distribuidora de ferretería y Distribuidora de comida."
            accion={botonCrear}
          />
        </div>
      )}
      <Tarjeta className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs text-zinc-600">
              <tr>
                <th scope="col" className="min-w-48 px-4 py-2.5 font-medium">Sucursal</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Precios</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Productos</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Pedidos</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {consulta.isPending && (
                <tr aria-hidden="true">
                  <td className="px-4 py-3" colSpan={5}>
                    <div className="h-4 w-2/3 animate-pulse rounded bg-zinc-100" />
                  </td>
                </tr>
              )}
              {consulta.data?.map((s) => (
                <tr key={s.id} onClick={() => navigate(`/sucursales/${s.id}`)} className="cursor-pointer hover:bg-zinc-50">
                  <td className="px-4 py-3">
                    <Link
                      to={`/sucursales/${s.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="font-medium text-zinc-900 hover:underline"
                    >
                      {s.nombre}
                    </Link>
                    <p className="text-xs text-zinc-500">
                      {s.ciudad} · /proveedores/{s.slug}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-zinc-600">{visibilidades[s.visibilidad_precios].texto}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatoMiles(s.productos_activos)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatoMiles(s.pedidos)}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {s.es_principal && <Insignia tono="amarillo">Principal</Insignia>}
                      <Insignia tono={s.activa ? 'verde' : 'gris'}>{s.activa ? 'Activa' : 'Desactivada'}</Insignia>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Tarjeta>
      <p className="mt-3 text-xs text-zinc-500">
        La sucursal principal no se puede desactivar. Al desactivar otra, sus productos dejan de verse en la tienda y sus
        pedidos abiertos siguen su curso.
      </p>
    </>
  )
}
