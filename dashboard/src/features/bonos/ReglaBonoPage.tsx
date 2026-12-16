import { useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, Gift, Search } from 'lucide-react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { Selector } from '@/components/ui/Selector'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import { CampoSucursal } from '@/features/sucursales/CampoSucursal'
import { sucursalPorDefecto, useSucursalActual } from '@/features/sucursales/contexto'
import {
  useCrearReglaBono,
  useEditarReglaBono,
  useReglaBono,
  type AlcanceBono,
  type DatosReglaBono,
  type ReglaBono,
} from '@/features/bonos/api'
import { bonoDeLinea, porcentaje } from '@/features/bonos/textos'
import { useCategorias } from '@/features/categorias/api'
import { ordenarArbol } from '@/features/categorias/arbol'
import { useProductos } from '@/features/productos/api'
import { esErrorApi } from '@/lib/api/errores'
import { formatoCOP } from '@/lib/formato'

type Valores = {
  nombre: string
  alcance: AlcanceBono
  producto: { id: number; nombre: string; sku: string; precio: number | null } | null
  categoria_id: string
  cantidad_minima: string
  porcentaje: string // "15" o "12,5"
  vigente_desde: string
  vigente_hasta: string
  vence: boolean
  vence_dias: string
  activa: boolean
}

type Errores = Partial<Record<string, string>>

const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })

function desde(r?: ReglaBono): Valores {
  return {
    nombre: r?.nombre ?? '',
    alcance: r?.alcance ?? 'producto',
    producto:
      r?.producto_id != null
        ? { id: r.producto_id, nombre: r.producto_nombre ?? '', sku: r.producto_sku ?? '', precio: r.producto_precio }
        : null,
    categoria_id: r?.categoria_id != null ? String(r.categoria_id) : '',
    cantidad_minima: r ? String(r.cantidad_minima) : '12',
    porcentaje: r ? String(r.porcentaje_bp / 100).replace('.', ',') : '',
    vigente_desde: r?.vigente_desde ?? hoy(),
    vigente_hasta: r?.vigente_hasta ?? '',
    vence: r ? r.vence_dias !== null : true,
    vence_dias: r?.vence_dias != null ? String(r.vence_dias) : '90',
    activa: r?.activa ?? true,
  }
}

// "15" → 1500; "12,5" → 1250. NaN si no es un número válido.
function aBp(texto: string) {
  const n = Number(texto.replace(',', '.'))
  return Number.isFinite(n) ? Math.round(n * 100) : NaN
}

export function ReglaBonoPage() {
  const { id } = useParams()
  const esNueva = id === 'nuevo'
  const consulta = useReglaBono(esNueva ? undefined : Number(id))

  if (!esNueva && consulta.isError) {
    return (
      <>
        <Volver />
        <Alerta tipo="error">
          {esErrorApi(consulta.error, 404) ? 'Esta regla no existe o es de otra distribuidora.' : consulta.error.message}
        </Alerta>
      </>
    )
  }
  if (!esNueva && !consulta.data) {
    return (
      <>
        <Volver />
        <div className="h-64 animate-pulse rounded-xl bg-white" aria-label="Cargando regla" />
      </>
    )
  }
  return <Formulario key={consulta.data?.actualizado_en ?? 'nueva'} regla={consulta.data} />
}

function Volver() {
  return (
    <Link to="/bonos" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
      <ArrowLeft className="size-4" aria-hidden="true" /> Bonos
    </Link>
  )
}

function Formulario({ regla }: { regla?: ReglaBono }) {
  const usuario = useUsuario()
  const navigate = useNavigate()
  const location = useLocation()
  const soloLectura = !gestionaEnCuenta(usuario, 'bonos:administrar')
  const sucursal = useSucursalActual()
  // La regla es de una sucursal: se elige al crear y no cambia después.
  const [sucursalElegida, setSucursalElegida] = useState<number | undefined>(undefined)
  const sucursalId = regla?.sucursal_id ?? sucursalElegida ?? sucursalPorDefecto(sucursal)
  const crear = useCrearReglaBono()
  const editar = useEditarReglaBono(regla?.id ?? 0)
  const [v, setV] = useState<Valores>(() => desde(regla))
  const [errores, setErrores] = useState<Errores>({})
  const [aviso] = useState(() => (location.state as { aviso?: string } | null)?.aviso)
  useEffect(() => {
    if (location.state) navigate(location.pathname, { replace: true, state: null })
  }, [location, navigate])

  const guardando = crear.isPending || editar.isPending
  const cambiado = JSON.stringify(v) !== JSON.stringify(desde(regla))

  function cambiar<K extends keyof Valores>(campo: K, valor: Valores[K]) {
    setV((x) => ({ ...x, [campo]: valor }))
    setErrores((e) => ({ ...e, [campo]: undefined, general: undefined }))
  }

  function validar(): Errores {
    const e: Errores = {}
    if (!v.nombre.trim()) e.nombre = 'Ponle un nombre a la regla, por ejemplo: "Martillos por docena"'
    if (v.alcance === 'producto' && !v.producto) e.producto_id = 'Elige el producto'
    if (v.alcance === 'categoria' && !v.categoria_id) e.categoria_id = 'Elige la categoría'
    const cant = Number(v.cantidad_minima)
    if (!Number.isInteger(cant) || cant < 1) e.cantidad_minima = 'Escribe cuántas unidades como mínimo'
    const bp = aBp(v.porcentaje)
    if (!(bp >= 1 && bp <= 10000)) e.porcentaje_bp = 'Escribe un porcentaje entre 0,01 y 100'
    if (v.vigente_hasta && v.vigente_hasta < v.vigente_desde) e.vigente_hasta = 'La fecha de fin no puede ser antes del inicio'
    if (v.vence && !(Number(v.vence_dias) >= 1)) e.vence_dias = 'Escribe en cuántos días vence'
    return e
  }

  function enviar(ev: FormEvent) {
    ev.preventDefault()
    const e = validar()
    setErrores(e)
    if (Object.keys(e).length > 0) return
    const datos: DatosReglaBono = {
      sucursal_id: regla ? undefined : sucursalId,
      nombre: v.nombre,
      alcance: v.alcance,
      producto_id: v.alcance === 'producto' ? (v.producto?.id ?? null) : null,
      categoria_id: v.alcance === 'categoria' ? Number(v.categoria_id) : null,
      cantidad_minima: Number(v.cantidad_minima),
      porcentaje_bp: aBp(v.porcentaje),
      vigente_desde: v.vigente_desde,
      vigente_hasta: v.vigente_hasta || null,
      vence_dias: v.vence ? Number(v.vence_dias) : null,
      activa: v.activa,
    }
    const alFallar = (err: Error) =>
      setErrores(esErrorApi(err) && err.campo ? { [err.campo]: err.message } : { general: err.message })
    if (regla) {
      editar.mutate(datos, { onError: alFallar })
    } else {
      crear.mutate(datos, {
        onSuccess: (r) => navigate(`/bonos/${r.id}`, { replace: true, state: { aviso: 'Regla creada.' } }),
        onError: alFallar,
      })
    }
  }

  return (
    <form onSubmit={enviar} noValidate className="mx-auto max-w-4xl">
      <Volver />
      <PageHeader
        titulo={regla ? regla.nombre : 'Crear regla de bono'}
        icono={Gift}
        acciones={
          !soloLectura && (
            <Boton type="submit" cargando={guardando} disabled={!!regla && !cambiado}>
              {regla ? 'Guardar cambios' : 'Crear regla'}
            </Boton>
          )
        }
      />
      <div className="mb-4 flex flex-col gap-2 empty:hidden">
        {aviso && !cambiado && <Alerta tipo="info">{aviso}</Alerta>}
        {editar.isSuccess && !cambiado && <Alerta tipo="info">Cambios guardados. Aplican a los pedidos que se envíen desde ahora.</Alerta>}
        {errores.general && <Alerta tipo="error">{errores.general}</Alerta>}
        {soloLectura && <Alerta tipo="info">Solo la distribuidora puede cambiar sus reglas de bono.</Alerta>}
        {regla && sucursal.sucursales.length > 1 && (
          <p className="text-sm text-zinc-600">
            Sucursal: <strong className="font-medium text-zinc-900">{regla.sucursal_nombre}</strong>. Aplica solo a sus
            productos y el bono entra a la billetera de esta sucursal.
          </p>
        )}
      </div>

      <fieldset disabled={soloLectura} className="grid gap-4 lg:grid-cols-[1fr_18rem] lg:items-start">
        <div className="flex min-w-0 flex-col gap-4">
          <Tarjeta className="p-5">
            <div className="flex flex-col gap-4">
              {!regla && (
                <CampoSucursal
                  valor={sucursalId}
                  onCambiar={(id) => {
                    setSucursalElegida(id)
                    // El producto elegido es de la sucursal anterior.
                    cambiar('producto', null)
                  }}
                  ayuda="La regla aplica a los productos de esta sucursal y el bono queda en su billetera."
                />
              )}
              <Campo
                etiqueta="Nombre de la regla"
                value={v.nombre}
                onChange={(e) => cambiar('nombre', e.target.value)}
                maxLength={120}
                placeholder="Martillos por docena"
                ayuda="Solo lo ves tú; a la ferretería le mostramos el porcentaje."
                error={errores.nombre}
              />
              <div>
                <p className="mb-2 text-sm font-medium text-zinc-800">¿A qué aplica?</p>
                <div className="grid gap-2 sm:grid-cols-3">
                  {(
                    [
                      ['producto', 'Un producto'],
                      ['categoria', 'Una categoría'],
                      ['catalogo', 'Todo mi catálogo'],
                    ] as [AlcanceBono, string][]
                  ).map(([valor, texto]) => (
                    <label
                      key={valor}
                      className={`flex cursor-pointer items-center gap-2 rounded-lg border p-3 text-sm ${
                        v.alcance === valor ? 'border-tinta bg-zinc-50 font-medium' : 'border-zinc-200 hover:border-zinc-400'
                      }`}
                    >
                      <input
                        type="radio"
                        name="alcance"
                        value={valor}
                        aria-label={texto}
                        checked={v.alcance === valor}
                        onChange={() => cambiar('alcance', valor)}
                        className="size-4 accent-tinta"
                      />
                      {texto}
                    </label>
                  ))}
                </div>
              </div>
              {v.alcance === 'producto' && (
                <SelectorProducto
                  sucursalId={sucursalId}
                  valor={v.producto}
                  onElegir={(p) => cambiar('producto', p)}
                  error={errores.producto_id}
                />
              )}
              {v.alcance === 'categoria' && (
                <SelectorCategoria
                  valor={v.categoria_id}
                  onElegir={(c) => cambiar('categoria_id', c)}
                  error={errores.categoria_id}
                />
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <Campo
                  etiqueta="Desde cuántas unidades"
                  inputMode="numeric"
                  value={v.cantidad_minima}
                  onChange={(e) => cambiar('cantidad_minima', e.target.value.replace(/\D/g, '').slice(0, 6))}
                  ayuda="De un mismo producto, en la misma línea del pedido."
                  error={errores.cantidad_minima}
                />
                <Campo
                  etiqueta="Bono (% del valor sin IVA)"
                  inputMode="decimal"
                  value={v.porcentaje}
                  onChange={(e) => cambiar('porcentaje', e.target.value.replace(/[^\d,.]/g, '').slice(0, 6))}
                  placeholder="15"
                  error={errores.porcentaje_bp}
                />
              </div>
            </div>
          </Tarjeta>

          <Tarjeta className="p-5">
            <h2 className="mb-3 text-sm font-semibold">Vigencia y vencimiento</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo
                etiqueta="Empieza"
                type="date"
                value={v.vigente_desde}
                onChange={(e) => cambiar('vigente_desde', e.target.value)}
                error={errores.vigente_desde}
              />
              <Campo
                etiqueta="Termina (opcional)"
                type="date"
                value={v.vigente_hasta}
                min={v.vigente_desde}
                onChange={(e) => cambiar('vigente_hasta', e.target.value)}
                ayuda="Vacío = sin fecha de fin."
                error={errores.vigente_hasta}
              />
            </div>
            <label className="mt-4 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={v.vence}
                aria-label="El bono ganado vence si no se usa"
                onChange={(e) => cambiar('vence', e.target.checked)}
                className="size-4 accent-tinta"
              />
              El bono ganado vence si no se usa
            </label>
            {v.vence && (
              <div className="mt-3 max-w-xs">
                <Campo
                  etiqueta="Vence a los (días)"
                  inputMode="numeric"
                  value={v.vence_dias}
                  onChange={(e) => cambiar('vence_dias', e.target.value.replace(/\D/g, '').slice(0, 4))}
                  ayuda="Contados desde que el pedido se entrega."
                  error={errores.vence_dias}
                />
              </div>
            )}
            {regla && (
              <label className="mt-4 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={v.activa}
                  aria-label="Regla activa"
                  onChange={(e) => cambiar('activa', e.target.checked)}
                  className="size-4 accent-tinta"
                />
                Regla activa (desactívala para dejar de dar este bono)
              </label>
            )}
          </Tarjeta>
        </div>

        <VistaPrevia v={v} />
      </fieldset>
    </form>
  )
}

function VistaPrevia({ v }: { v: Valores }) {
  const bp = aBp(v.porcentaje)
  const cant = Number(v.cantidad_minima)
  const valido = bp >= 1 && bp <= 10000 && cant >= 1
  const precio = v.alcance === 'producto' ? v.producto?.precio : null
  return (
    <Tarjeta className="p-4 text-sm lg:sticky lg:top-4">
      <h2 className="mb-2 font-semibold">Así funciona</h2>
      {!valido ? (
        <p className="text-zinc-500">Completa la cantidad y el porcentaje para ver un ejemplo.</p>
      ) : precio ? (
        <p className="text-zinc-700">
          Si una ferretería lleva <strong>{cant} und.</strong> a {formatoCOP(precio)} ({formatoCOP(precio * cant)} sin IVA), gana{' '}
          <strong className="text-zinc-900">{formatoCOP(bonoDeLinea(precio, cant, bp))}</strong> en bono (
          {porcentaje(bp)}).
        </p>
      ) : (
        <p className="text-zinc-700">
          Por cada <strong>$ 100.000</strong> sin IVA en productos que califiquen (desde {cant} und. del mismo producto),
          la ferretería gana <strong className="text-zinc-900">{formatoCOP(bonoDeLinea(100000, 1, bp))}</strong> en bono.
        </p>
      )}
      <ul className="mt-3 flex flex-col gap-1.5 border-t border-zinc-100 pt-3 text-xs text-zinc-600">
        <li>Entra a su billetera cuando marcas el pedido como entregado.</li>
        <li>Solo lo puede usar en pedidos a tu distribuidora.</li>
        <li>{v.vence && Number(v.vence_dias) >= 1 ? `Vence a los ${v.vence_dias} días si no lo usa.` : 'No vence.'}</li>
      </ul>
    </Tarjeta>
  )
}

function SelectorProducto({
  sucursalId,
  valor,
  onElegir,
  error,
}: {
  sucursalId: number | undefined
  valor: Valores['producto']
  onElegir: (p: Valores['producto']) => void
  error?: string
}) {
  const [texto, setTexto] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setQ(texto.trim()), 300)
    return () => clearTimeout(t)
  }, [texto])
  const resultados = useProductos({ q, estado: 'activo', sucursal: sucursalId }, { habilitado: q.length >= 2 })

  if (valor) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-sm">
        <span className="min-w-0">
          <span className="block truncate font-medium">{valor.nombre}</span>
          <span className="text-xs text-zinc-500">
            {valor.sku} · {valor.precio === null ? 'Se negocia' : `${formatoCOP(valor.precio)} sin IVA`}
          </span>
        </span>
        <Boton type="button" variante="secundario" onClick={() => onElegir(null)}>
          Cambiar
        </Boton>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-1">
      <label className="text-sm font-medium text-zinc-800" htmlFor="buscar-producto-bono">
        Producto
      </label>
      <div
        className={`flex items-center gap-2 rounded-md border bg-white px-3 py-2 text-sm focus-within:ring-2 focus-within:ring-marca/50 ${
          error ? 'border-red-500' : 'border-zinc-300'
        }`}
      >
        <Search className="size-4 text-zinc-500" aria-hidden="true" />
        <input
          id="buscar-producto-bono"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Busca por nombre, SKU o marca"
          className="w-full bg-transparent outline-none"
          autoComplete="off"
        />
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
      {q.length >= 2 && (
        <ul className="mt-1 max-h-60 divide-y divide-zinc-100 overflow-y-auto rounded-md border border-zinc-200">
          {resultados.isPending && <li className="px-3 py-2 text-zinc-500">Buscando…</li>}
          {resultados.data?.items.length === 0 && <li className="px-3 py-2 text-zinc-500">Ningún producto activo coincide.</li>}
          {resultados.data?.items.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => onElegir({ id: p.id, nombre: p.nombre, sku: p.sku, precio: p.precio })}
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-zinc-50"
              >
                <span className="min-w-0">
                  <span className="block truncate">{p.nombre}</span>
                  <span className="text-xs text-zinc-500">{p.sku}</span>
                </span>
                <span className="shrink-0 text-xs text-zinc-600 tabular-nums">
                  {p.precio === null ? 'Se negocia' : formatoCOP(p.precio)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function SelectorCategoria({ valor, onElegir, error }: { valor: string; onElegir: (c: string) => void; error?: string }) {
  const categorias = useCategorias()
  return (
    <Selector
      etiqueta="Categoría"
      value={valor}
      onChange={(e) => onElegir(e.target.value)}
      ayuda="Si eliges una categoría principal, incluye sus subcategorías."
      error={error}
    >
      <option value="">Elige una categoría…</option>
      {ordenarArbol(categorias.data ?? []).map((n) => (
        <option key={n.categoria.id} value={n.categoria.id}>
          {n.ruta}
        </option>
      ))}
    </Selector>
  )
}
