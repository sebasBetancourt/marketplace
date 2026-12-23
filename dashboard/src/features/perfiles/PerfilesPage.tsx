import { Plus, ShieldCheck } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { resumenPermisos, useModulos, usePerfiles } from '@/features/perfiles/api'

// Configuración → Perfiles: qué módulos puede usar cada miembro del equipo.
export function PerfilesPage() {
  const perfiles = usePerfiles()
  const modulos = useModulos()
  const navigate = useNavigate()

  return (
    <>
      <PageHeader
        titulo="Perfiles del equipo"
        icono={ShieldCheck}
        acciones={
          <Link
            to="/perfiles/nuevo"
            className="inline-flex items-center gap-1.5 rounded-lg bg-tinta px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-tinta-hover"
          >
            <Plus className="size-4" aria-hidden="true" /> Crear perfil
          </Link>
        }
      />
      <p className="mb-4 max-w-2xl text-sm text-zinc-600">
        Un perfil dice qué módulos puede usar un miembro de tu equipo y si solo los ve o también los gestiona. Lo asignas
        en la ficha de cada usuario, junto con las sucursales que puede ver. Los cambios aplican de inmediato.
      </p>
      {perfiles.isError && <Alerta tipo="error">No pudimos cargar los perfiles. {perfiles.error.message}</Alerta>}
      <Tarjeta className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs text-zinc-600">
              <tr>
                <th scope="col" className="min-w-40 px-4 py-2.5 font-medium">Perfil</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Módulos</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Usuarios</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {perfiles.isPending && (
                <tr aria-hidden="true">
                  <td className="px-4 py-3" colSpan={3}>
                    <div className="h-4 w-2/3 animate-pulse rounded bg-zinc-100" />
                  </td>
                </tr>
              )}
              {perfiles.data?.map((p) => (
                <tr key={p.id} onClick={() => navigate(`/perfiles/${p.id}`)} className="cursor-pointer hover:bg-zinc-50">
                  <td className="px-4 py-3">
                    <Link
                      to={`/perfiles/${p.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="font-medium text-zinc-900 hover:underline"
                    >
                      {p.nombre}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-zinc-600">{resumenPermisos(modulos.data ?? [], p.permisos)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{p.usuarios}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {perfiles.data?.length === 0 && (
          <p className="px-4 py-10 text-center text-sm text-zinc-500">Todavía no tienes perfiles. Crea el primero.</p>
        )}
      </Tarjeta>
    </>
  )
}
