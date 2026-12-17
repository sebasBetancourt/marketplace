import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { LogOut, Menu, PanelLeft, Search, Settings, X } from 'lucide-react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router'
import { navegacion, normalizar, visible } from '@/app/navegacion'
import { Logo } from '@/components/Logo'
import { useUsuario } from '@/features/auth/contexto'
import { AvisoSuspension } from '@/features/proveedores/AvisoSuspension'
import { etiquetaRol } from '@/features/auth/roles'
import { useLogout } from '@/features/auth/sesion'
import { SelectorSucursal } from '@/features/sucursales/SelectorSucursal'
import { SucursalProvider } from '@/features/sucursales/SucursalProvider'

const esMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

export function AppLayout() {
  const usuario = useUsuario()
  const logout = useLogout()
  const navigate = useNavigate()

  const [busqueda, setBusqueda] = useState('')
  const [compacto, setCompacto] = useState(false) // escritorio: solo íconos
  const [abiertoMovil, setAbiertoMovil] = useState(false) // celular: menú desplegado
  const buscador = useRef<HTMLInputElement>(null)

  // El menú muestra solo lo que la sesión puede usar (rol o perfil). Es UX: la API valida igual.
  const propios = useMemo(() => navegacion.filter((i) => visible(i, usuario)), [usuario])
  const items = useMemo(() => {
    const q = normalizar(busqueda)
    if (!q) return propios
    return propios.filter((i) => [i.etiqueta, ...(i.sinonimos ?? [])].some((t) => normalizar(t).includes(q)))
  }, [propios, busqueda])

  // Ctrl K (⌘K en Mac) lleva al buscador desde cualquier parte del dashboard.
  useEffect(() => {
    function alPresionar(e: globalThis.KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setCompacto(false)
        setAbiertoMovil(true)
        buscador.current?.focus()
      }
    }
    window.addEventListener('keydown', alPresionar)
    return () => window.removeEventListener('keydown', alPresionar)
  }, [])

  // Al ir a una sección se cierra el menú en celular y se limpia la búsqueda.
  function alNavegar() {
    setAbiertoMovil(false)
    setBusqueda('')
  }

  function teclaBuscador(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && items[0]) {
      alNavegar()
      navigate(items[0].ruta)
    }
    if (e.key === 'Escape') {
      setBusqueda('')
      buscador.current?.blur()
    }
  }

  const claseItem = (activo: boolean) =>
    `group flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm transition ${
      activo ? 'bg-white/12 font-semibold text-white' : 'text-zinc-300 hover:bg-white/6 hover:text-white'
    } ${compacto ? 'md:justify-center' : ''}`

  return (
    <SucursalProvider>
      <div className="flex h-dvh bg-tinta print:block print:h-auto print:bg-white">
        {/* Fondo oscuro detrás del menú en celular */}
        {abiertoMovil && (
          <button
            className="fixed inset-0 z-30 bg-black/50 md:hidden"
            aria-label="Cerrar menú"
            onClick={() => setAbiertoMovil(false)}
          />
        )}

        <aside
          className={`fixed inset-y-0 left-0 z-40 flex w-64 print:hidden flex-col bg-tinta px-3 py-3 text-white transition-transform md:static md:translate-x-0 ${
            abiertoMovil ? 'translate-x-0' : '-translate-x-full'
          } ${compacto ? 'md:w-16' : 'md:w-60'}`}
          aria-label="Menú del dashboard"
        >
          <div className={`mb-3 flex items-center gap-2 px-1 ${compacto ? 'md:flex-col' : 'justify-between'}`}>
            <Link to="/" className="flex items-center gap-2" aria-label="S.T.A.R, inicio">
              <Logo tamano={32} />
              {!compacto && <span className="text-sm font-bold tracking-wide">S.T.A.R</span>}
            </Link>
            <button
              onClick={() => setCompacto((c) => !c)}
              className="hidden rounded-md p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white md:block"
              aria-label={compacto ? 'Expandir menú' : 'Contraer menú'}
              title={compacto ? 'Expandir menú' : 'Contraer menú'}
            >
              <PanelLeft className="size-4" />
            </button>
            <button
              onClick={() => setAbiertoMovil(false)}
              className="rounded-md p-1.5 text-zinc-400 hover:bg-white/10 md:hidden"
              aria-label="Cerrar menú"
            >
              <X className="size-4" />
            </button>
          </div>

          <SelectorSucursal compacto={compacto} />

          {!compacto && (
            <label className="mb-4 flex items-center gap-2 rounded-lg bg-white/10 px-2.5 py-1.5 text-sm text-zinc-400 focus-within:bg-white/15 focus-within:ring-1 focus-within:ring-marca/60">
              <Search className="size-4 shrink-0" aria-hidden="true" />
              <input
                ref={buscador}
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                onKeyDown={teclaBuscador}
                placeholder="Buscar"
                aria-label="Buscar una sección"
                className="w-full bg-transparent text-white outline-none placeholder:text-zinc-400"
              />
              <kbd className="shrink-0 font-sans text-xs text-zinc-500">{esMac ? '⌘K' : 'Ctrl K'}</kbd>
            </label>
          )}

          <nav className="flex flex-col gap-0.5" aria-label="Principal">
            {items.map((item) => (
              <NavLink
                key={item.ruta}
                to={item.ruta}
                end={item.ruta === '/'}
                title={compacto ? item.etiqueta : undefined}
                onClick={alNavegar}
                className={({ isActive }) => claseItem(isActive)}
              >
                {({ isActive }) => (
                  <>
                    <item.icono
                      className={`size-4 shrink-0 ${isActive ? 'text-marca' : 'text-zinc-400 group-hover:text-zinc-200'}`}
                      aria-hidden="true"
                    />
                    <span className={compacto ? 'md:sr-only' : ''}>{item.etiqueta}</span>
                  </>
                )}
              </NavLink>
            ))}
            {items.length === 0 && (
              <p className="px-2.5 py-2 text-xs text-zinc-500">No hay secciones que coincidan con “{busqueda}”.</p>
            )}
          </nav>

          <div className="mt-auto flex flex-col gap-0.5 pt-4">
            <NavLink
              to="/seguridad"
              title={compacto ? 'Seguridad de la cuenta' : undefined}
              onClick={alNavegar}
              className={({ isActive }) => claseItem(isActive)}
            >
              <Settings className="size-4 shrink-0 text-zinc-400" aria-hidden="true" />
              <span className={compacto ? 'md:sr-only' : ''}>Seguridad de la cuenta</span>
            </NavLink>

            <div className={`mt-2 flex items-center gap-2.5 border-t border-white/10 px-1 pt-3 ${compacto ? 'md:flex-col' : ''}`}>
              <span
                className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-marca text-xs font-bold text-marca-contraste"
                aria-hidden="true"
              >
                {iniciales(usuario.nombre)}
              </span>
              {!compacto && (
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{usuario.nombre}</p>
                  <p className="truncate text-xs text-zinc-400">{etiquetaRol[usuario.rol]}</p>
                </div>
              )}
              <button
                onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/login', { replace: true }) })}
                disabled={logout.isPending}
                className="rounded-md p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white disabled:opacity-50"
                aria-label="Cerrar sesión"
                title="Cerrar sesión"
              >
                <LogOut className="size-4" />
              </button>
            </div>
          </div>
        </aside>

        {/* El contenido va en un panel claro con esquinas redondeadas sobre el fondo negro. */}
        <div className="flex min-w-0 flex-1 flex-col md:py-2 md:pr-2 print:block print:p-0">
          <div className="flex items-center gap-3 px-4 py-3 text-white md:hidden print:hidden">
            <button onClick={() => setAbiertoMovil(true)} className="rounded-md p-1.5 hover:bg-white/10" aria-label="Abrir menú">
              <Menu className="size-5" />
            </button>
            <Logo tamano={28} />
            <span className="text-sm font-bold tracking-wide">S.T.A.R</span>
          </div>
          <main className="flex-1 overflow-y-auto bg-zinc-100 px-4 py-4 md:rounded-xl md:px-6 print:overflow-visible print:bg-white print:p-0">
            <div className="mx-auto max-w-5xl">
              {usuario.rol === 'proveedor' && <AvisoSuspension />}
              <Outlet />
            </div>
          </main>
        </div>
      </div>
    </SucursalProvider>
  )
}

function iniciales(nombre: string) {
  const partes = nombre.trim().split(/\s+/)
  return ((partes[0]?.[0] ?? '') + (partes[1]?.[0] ?? '')).toUpperCase()
}
