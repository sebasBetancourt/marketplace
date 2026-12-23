import { useEffect, useState } from 'react'
import { Plus, Search, UsersRound } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Insignia } from '@/components/ui/Insignia'
import { useUsuario } from '@/features/auth/contexto'
import { etiquetaRol } from '@/features/auth/roles'
import { useProveedores } from '@/features/proveedores/api'
import { POR_PAGINA, useUsuarios, type UsuarioAdmin } from '@/features/usuarios/api'
import { formatoFechaHora } from '@/lib/fecha'

type Pestana = 'activos' | 'inactivos' | 'ferreterias'

const pestanasBase: { valor: Pestana; texto: string }[] = [
  { valor: 'activos', texto: 'Activos' },
  { valor: 'inactivos', texto: 'Inactivos' },
]

function tonoRol(rol: UsuarioAdmin['rol']) {
  if (rol === 'superadmin') return 'amarillo' as const
  if (rol === 'proveedor') return 'verde' as const
  if (rol === 'cliente') return 'gris' as const
  return 'gris' as const
}

export function UsuariosPage() {
  const yo = useUsuario()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const esSuperadmin = yo.rol === 'superadmin'
  const pestanas = esSuperadmin
    ? [...pestanasBase, { valor: 'ferreterias' as Pestana, texto: 'Ferreterías' }]
    : pestanasBase

  const pestana = (params.get('tab') as Pestana | null) ?? 'activos'
  const q = params.get('q') ?? ''
  const pagina = Math.max(1, Number(params.get('pagina')) || 1)

  const [texto, setTexto] = useState(q)
  useEffect(() => {
    const t = setTimeout(() => {
      if (texto.trim() === q) return
      setParams(
        (p) => {
          if (texto.trim()) p.set('q', texto.trim())
          else p.delete('q')
          p.delete('pagina')
          return p
        },
        { replace: true },
      )
    }, 300)
    return () => clearTimeout(t)
  }, [texto, q, setParams])

  const consulta = useUsuarios({
    q,
    pagina,
    activo: pestana === 'ferreterias' ? undefined : pestana === 'activos',
    rol: pestana === 'ferreterias' ? 'cliente' : undefined,
  })
  const proveedores = useProveedores({ pagina: 1 })
  const nombres = new Map((proveedores.data?.items ?? []).map((p) => [p.id, p.nombre]))

  const datos = consulta.data
  const sinFiltros = !q && pestana === 'activos'

  function cambiarPestana(t: Pestana) {
    setParams((p) => {
      if (t === 'activos') p.delete('tab')
      else p.set('tab', t)
      p.delete('pagina')
      return p
    })
  }

  const botonAgregar = (
    <Link
      to="/usuarios/nuevo"
      className="inline-flex items-center gap-1.5 rounded-lg bg-tinta px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-tinta-hover"
    >
      <Plus className="size-4" aria-hidden="true" /> Agregar usuario
    </Link>
  )

  if (datos && datos.total === 0 && sinFiltros && pagina === 1) {
    return (
      <>
        <PageHeader titulo="Usuarios" icono={UsersRound} />
        <EstadoVacio
          icono={UsersRound}
          titulo="Administra quién entra al dashboard"
          descripcion="Crea cuentas para tu equipo, asígnales un rol y restablece contraseñas cuando alguien la olvide."
          accion={botonAgregar}
        />
      </>
    )
  }

  const desde = datos ? (datos.pagina - 1) * datos.por_pagina + 1 : 0
  const hasta = datos ? Math.min(datos.pagina * datos.por_pagina, datos.total) : 0
  const totalPaginas = datos ? Math.max(1, Math.ceil(datos.total / POR_PAGINA)) : 1

  return (
    <>
      <PageHeader titulo="Usuarios" icono={UsersRound} acciones={botonAgregar} />

      {consulta.isError && (
        <div className="mb-4">
          <Alerta tipo="error">No pudimos cargar los usuarios. {consulta.error.message}</Alerta>
        </div>
      )}

      <Tarjeta className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-zinc-200 px-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
          <nav className="-mb-px flex gap-1 overflow-x-auto" aria-label="Filtrar usuarios">
            {pestanas.map((p) => {
              const activa = p.valor === pestana
              return (
                <button
                  key={p.valor}
                  onClick={() => cambiarPestana(p.valor)}
                  aria-current={activa ? 'page' : undefined}
                  className={`shrink-0 rounded-t-md border-b-2 px-3 py-2 text-sm ${
                    activa ? 'border-tinta font-semibold text-zinc-900' : 'border-transparent text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  {p.texto}
                </button>
              )
            })}
          </nav>
          <label className="mb-2 flex items-center gap-2 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-sm focus-within:border-marca-texto focus-within:ring-2 focus-within:ring-marca/50 sm:w-72">
            <Search className="size-4 text-zinc-500" aria-hidden="true" />
            <input
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Buscar por nombre, email o celular"
              aria-label="Buscar usuarios"
              className="w-full bg-transparent outline-none"
            />
          </label>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs text-zinc-600">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Nombre
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Contacto
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Rol
                </th>
                {esSuperadmin && (
                  <th scope="col" className="px-4 py-2.5 font-medium">
                    Distribuidora
                  </th>
                )}
                <th scope="col" className="px-4 py-2.5 font-medium">
                  2FA
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  Último acceso
                </th>
              </tr>
            </thead>
            <tbody className={`divide-y divide-zinc-100 ${consulta.isFetching ? 'opacity-60' : ''}`}>
              {consulta.isPending &&
                Array.from({ length: 5 }, (_, i) => (
                  <tr key={i} aria-hidden="true">
                    <td className="px-4 py-3" colSpan={esSuperadmin ? 6 : 5}>
                      <div className="h-4 w-2/3 animate-pulse rounded bg-zinc-100" />
                    </td>
                  </tr>
                ))}
              {datos?.items.map((u) => (
                <tr
                  key={u.id}
                  className="cursor-pointer hover:bg-zinc-50"
                  onClick={() => navigate(`/usuarios/${u.id}`)}
                >
                  <td className="px-4 py-3 font-medium text-zinc-900">{u.nombre}</td>
                  <td className="px-4 py-3 text-zinc-700">
                    {u.email ?? u.telefono ?? '—'}
                    {u.email && u.telefono && <span className="mt-0.5 block text-xs text-zinc-500">{u.telefono}</span>}
                  </td>
                  <td className="px-4 py-3">
                    <Insignia tono={tonoRol(u.rol)}>{etiquetaRol[u.rol]}</Insignia>
                    {u.perfil_nombre && <span className="mt-0.5 block text-xs text-zinc-500">{u.perfil_nombre}</span>}
                  </td>
                  {esSuperadmin && (
                    <td className="px-4 py-3 text-zinc-700">
                      {u.proveedor_id ? (nombres.get(u.proveedor_id) ?? `Distribuidora ${u.proveedor_id}`) : '—'}
                    </td>
                  )}
                  <td className="px-4 py-3">{u.dos_pasos ? 'Activo' : '—'}</td>
                  <td className="px-4 py-3 text-zinc-600">
                    {u.ultimo_acceso_en ? formatoFechaHora(u.ultimo_acceso_en) : 'Nunca'}
                  </td>
                </tr>
              ))}
              {datos && datos.items.length === 0 && (
                <tr>
                  <td colSpan={esSuperadmin ? 6 : 5} className="px-4 py-8 text-center text-zinc-500">
                    No hay usuarios con ese filtro.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {datos && datos.total > 0 && (
          <div className="flex items-center justify-between border-t border-zinc-200 px-4 py-2.5 text-xs text-zinc-600">
            <span>
              {desde}–{hasta} de {datos.total}
            </span>
            {totalPaginas > 1 && (
              <div className="flex gap-2">
                <button
                  disabled={pagina <= 1}
                  onClick={() =>
                    setParams((p) => {
                      p.set('pagina', String(pagina - 1))
                      return p
                    })
                  }
                  className="disabled:opacity-40"
                >
                  Anterior
                </button>
                <button
                  disabled={pagina >= totalPaginas}
                  onClick={() =>
                    setParams((p) => {
                      p.set('pagina', String(pagina + 1))
                      return p
                    })
                  }
                  className="disabled:opacity-40"
                >
                  Siguiente
                </button>
              </div>
            )}
          </div>
        )}
      </Tarjeta>
    </>
  )
}
