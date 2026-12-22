import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, Tag } from 'lucide-react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { AreaTexto } from '@/components/ui/AreaTexto'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { Selector } from '@/components/ui/Selector'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import { CampoSucursal } from '@/features/sucursales/CampoSucursal'
import { sucursalPorDefecto, useSucursalActual } from '@/features/sucursales/contexto'
import {
  useBloquearProducto,
  useCrearProducto,
  useDesbloquearProducto,
  useEditarProducto,
  useProducto,
  type DatosProducto,
  type Producto,
} from '@/features/productos/api'
import { useCategorias } from '@/features/categorias/api'
import { useUnidadesDian } from '@/features/facturacion/api'
import { ordenarArbol } from '@/features/categorias/arbol'
import { EstadoInsignia } from '@/features/productos/EstadoInsignia'
import { FotosProducto } from '@/features/productos/FotosProducto'
import { etiquetaMotivo, useMovimientosProducto } from '@/features/stock/api'
import { esErrorApi } from '@/lib/api/errores'
import { formatoFechaHora } from '@/lib/fecha'
import { conIva, formatoCOP, formatoMiles } from '@/lib/formato'

const UNIDADES = ['unidad', 'caja', 'paquete', 'par', 'juego', 'metro', 'rollo', 'galón', 'cuñete', 'kilo', 'bulto']

// /productos/nuevo y /productos/:id usan la misma ficha.
export function ProductoPage() {
  const { id } = useParams()
  const esNuevo = id === 'nuevo'
  const idNumero = esNuevo ? undefined : Number(id)
  const producto = useProducto(idNumero)

  if (!esNuevo && producto.isPending) {
    return <p className="text-sm text-zinc-500" role="status">Cargando producto…</p>
  }
  if (!esNuevo && producto.isError) {
    return (
      <>
        <Volver />
        <Alerta tipo="error">
          {esErrorApi(producto.error, 404) ? 'Este producto no existe o no es de tu distribuidora.' : producto.error.message}
        </Alerta>
      </>
    )
  }
  // key: al pasar de un producto a otro, el formulario arranca limpio.
  return <Formulario key={id} producto={producto.data} />
}

type Valores = {
  nombre: string
  descripcion: string
  sku: string
  marca: string
  unidad_venta: string
  unidad_dian: string
  categoria_id: string
  precio: string // solo dígitos
  sinPrecio: boolean
  iva_pct: '0' | '5' | '19'
  activo: boolean
  stock_inicial: string
}

function valoresDe(p?: Producto): Valores {
  return {
    nombre: p?.nombre ?? '',
    descripcion: p?.descripcion ?? '',
    sku: p?.sku ?? '',
    marca: p?.marca ?? '',
    unidad_venta: p?.unidad_venta ?? 'unidad',
    unidad_dian: p?.unidad_dian ?? '94',
    categoria_id: p?.categoria_id ? String(p.categoria_id) : '',
    precio: p?.precio != null ? String(p.precio) : '',
    sinPrecio: p ? p.precio === null : false,
    iva_pct: (p ? String(p.iva_pct) : '19') as Valores['iva_pct'],
    activo: p?.activo ?? true,
    stock_inicial: '',
  }
}

function Formulario({ producto }: { producto?: Producto }) {
  const usuario = useUsuario()
  const navigate = useNavigate()
  const location = useLocation()
  const categorias = useCategorias()
  const crear = useCrearProducto()
  const editar = useEditarProducto(producto?.id ?? 0)

  const esNuevo = !producto
  // Los productos los edita su distribuidora (dueño o equipo con permiso). El
  // superadmin los ve y los modera.
  const soloLectura = !gestionaEnCuenta(usuario, 'productos:editar')
  const sucursal = useSucursalActual()
  const [sucursalId, setSucursalId] = useState<number | undefined>(undefined)

  const [v, setV] = useState<Valores>(() => valoresDe(producto))
  const unidadesDian = useUnidadesDian()
  // Base para saber si hay cambios sin guardar; se renueva al guardar.
  const [inicial, setInicial] = useState(v)
  const [errores, setErrores] = useState<Partial<Record<keyof Valores | 'sucursal_id', string>>>({})
  const [general, setGeneral] = useState<string | null>(null)
  // El aviso ("Producto creado.") llega en el estado del historial. Se lee una
  // vez y se borra, para que no vuelva a salir al recargar la página.
  const [aviso, setAviso] = useState(() => (location.state as { aviso?: string } | null)?.aviso)
  useEffect(() => {
    if ((location.state as { aviso?: string } | null)?.aviso) {
      navigate(location.pathname, { replace: true, state: null })
    }
  }, [location, navigate])

  const cambiado = JSON.stringify(v) !== JSON.stringify(inicial)
  const guardando = crear.isPending || editar.isPending

  function cambiar<K extends keyof Valores>(campo: K, valor: Valores[K]) {
    setV((x) => ({ ...x, [campo]: valor }))
    if (errores[campo]) setErrores((e) => ({ ...e, [campo]: undefined }))
  }

  function validar() {
    const e: typeof errores = {}
    if (!v.nombre.trim()) e.nombre = 'Escribe el nombre del producto'
    if (!v.sku.trim()) e.sku = 'Escribe el SKU o la referencia'
    if (!v.sinPrecio && !v.precio) e.precio = 'Escribe el precio o marca "Se negocia"'
    return e
  }

  function enviar(ev: FormEvent) {
    ev.preventDefault()
    setGeneral(null)
    const e = validar()
    setErrores(e)
    if (Object.keys(e).length) {
      document.querySelector<HTMLElement>(`[name="${Object.keys(e)[0]}"]`)?.focus()
      return
    }

    const datos: DatosProducto = {
      nombre: v.nombre,
      descripcion: v.descripcion,
      sku: v.sku,
      marca: v.marca,
      unidad_venta: v.unidad_venta,
      unidad_dian: v.unidad_dian,
      categoria_id: v.categoria_id ? Number(v.categoria_id) : null,
      precio: v.sinPrecio ? null : Number(v.precio),
      iva_pct: Number(v.iva_pct) as DatosProducto['iva_pct'],
      activo: v.activo,
    }
    const alFallar = (err: Error) => {
      if (esErrorApi(err) && err.campo) {
        const campo = (err.campo === 'iva_pct' ? 'iva_pct' : err.campo) as keyof Valores
        setErrores({ [campo]: err.message })
      } else {
        setGeneral(err.message)
      }
    }

    if (esNuevo) {
      crear.mutate(
        { ...datos, stock_inicial: Number(v.stock_inicial) || 0, sucursal_id: sucursalId ?? sucursalPorDefecto(sucursal) },
        {
          onSuccess: (p) => navigate(`/productos/${p.id}`, { replace: true, state: { aviso: 'Producto creado.' } }),
          onError: alFallar,
        },
      )
    } else {
      editar.mutate(datos, {
        // Misma página: no se navega, se toman los valores guardados como nueva base.
        onSuccess: (p) => {
          const guardados = valoresDe(p)
          setV(guardados)
          setInicial(guardados)
          setAviso('Cambios guardados.')
        },
        onError: alFallar,
      })
    }
  }

  const precio = Number(v.precio) || 0
  const ivaPct = Number(v.iva_pct)

  return (
    <form onSubmit={enviar} noValidate>
      <Volver />
      <PageHeader
        titulo={esNuevo ? 'Agregar producto' : producto.nombre}
        icono={Tag}
        acciones={
          <>
            {producto && <EstadoInsignia estado={producto.estado} />}
            {!soloLectura && (
              <Boton type="submit" cargando={guardando} disabled={!cambiado}>
                {esNuevo ? 'Guardar producto' : 'Guardar cambios'}
              </Boton>
            )}
          </>
        }
      />

      <div className="mb-4 flex flex-col gap-2 empty:hidden">
        {aviso && !cambiado && <Alerta tipo="info">{aviso}</Alerta>}
        {general && <Alerta tipo="error">{general}</Alerta>}
        {producto?.estado === 'bloqueado' && (
          <Alerta tipo="error">
            <strong>Bloqueado por S.T.A.R:</strong> {producto.motivo_bloqueo}. No se muestra en la tienda aunque esté
            activo.
          </Alerta>
        )}
        {soloLectura && usuario.proveedor_id === null && (
          <Alerta tipo="aviso">
            Este producto es de {producto?.proveedor_nombre}. Solo su distribuidora puede editarlo; tú puedes bloquearlo.
          </Alerta>
        )}
        {soloLectura && usuario.proveedor_id !== null && (
          <Alerta tipo="info">Puedes ver este producto, pero no editarlo. Pídele permiso al dueño de la cuenta.</Alerta>
        )}
        {producto && sucursal.sucursales.length > 1 && (
          <p className="text-sm text-zinc-600">
            Sucursal: <strong className="font-medium text-zinc-900">{producto.sucursal_nombre}</strong>
          </p>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        {/* fieldset disabled deshabilita todo lo de adentro: la moderación va afuera. */}
        <fieldset disabled={soloLectura} className="flex min-w-0 flex-col gap-4">
          <Seccion titulo="Información">
            <Campo
              etiqueta="Nombre"
              name="nombre"
              value={v.nombre}
              onChange={(e) => cambiar('nombre', e.target.value)}
              maxLength={200}
              placeholder="Alicate universal 8 pulgadas"
              ayuda="Como lo buscan las ferreterías: tipo de producto, medida y marca."
              error={errores.nombre}
              autoFocus={esNuevo}
            />
            <AreaTexto
              etiqueta="Descripción"
              name="descripcion"
              value={v.descripcion}
              onChange={(e) => cambiar('descripcion', e.target.value)}
              maxLength={5000}
              ayuda="Opcional. Materiales, usos, contenido de la caja."
              error={errores.descripcion}
            />
          </Seccion>

          <Seccion titulo="Precio">
            <label className="flex items-center gap-2 text-sm text-zinc-700">
              <input
                type="checkbox"
                checked={v.sinPrecio}
                onChange={(e) => cambiar('sinPrecio', e.target.checked)}
                className="size-4 accent-tinta"
              />
              Se negocia con cada ferretería (no publicar precio)
            </label>
            {!v.sinPrecio && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Campo
                  etiqueta="Precio por unidad de venta"
                  name="precio"
                  inputMode="numeric"
                  value={v.precio ? formatoMiles(Number(v.precio)) : ''}
                  onChange={(e) => cambiar('precio', e.target.value.replace(/\D/g, '').slice(0, 13))}
                  placeholder="0"
                  ayuda="En pesos, sin IVA."
                  error={errores.precio}
                />
                <Selector
                  etiqueta="IVA"
                  name="iva_pct"
                  value={v.iva_pct}
                  onChange={(e) => cambiar('iva_pct', e.target.value as Valores['iva_pct'])}
                  error={errores.iva_pct}
                >
                  <option value="19">19 %</option>
                  <option value="5">5 %</option>
                  <option value="0">Sin IVA (exento o excluido)</option>
                </Selector>
              </div>
            )}
            {!v.sinPrecio && precio > 0 && (
              <p className="rounded-md bg-zinc-50 px-3 py-2 text-sm text-zinc-700">
                La ferretería paga <strong>{formatoCOP(conIva(precio, ivaPct))}</strong>
                {ivaPct > 0 ? ` (${formatoCOP(precio)} + IVA ${ivaPct} %)` : ' (sin IVA)'} por {v.unidad_venta}.
              </p>
            )}
          </Seccion>

          <Seccion titulo="Inventario">
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo
                etiqueta="SKU o referencia"
                name="sku"
                value={v.sku}
                onChange={(e) => cambiar('sku', e.target.value)}
                maxLength={60}
                ayuda="Tu código interno o la referencia del fabricante."
                error={errores.sku}
              />
              <Campo
                etiqueta="Unidad de venta"
                name="unidad_venta"
                value={v.unidad_venta}
                onChange={(e) => cambiar('unidad_venta', e.target.value)}
                list="unidades"
                maxLength={30}
                ayuda="Cómo se vende: unidad, caja, metro…"
                error={errores.unidad_venta}
              />
              <datalist id="unidades">
                {UNIDADES.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
              <Selector
                etiqueta="Unidad para la factura (DIAN)"
                name="unidad_dian"
                value={v.unidad_dian}
                onChange={(e) => cambiar('unidad_dian', e.target.value)}
                ayuda="La que exige la factura electrónica."
                error={errores.unidad_dian}
              >
                {(unidadesDian.data?.items ?? [{ codigo: '94', nombre: 'unidad' }]).map((u) => (
                  <option key={u.codigo} value={u.codigo}>
                    {u.nombre} ({u.codigo})
                  </option>
                ))}
              </Selector>
            </div>
            {esNuevo && (
              <CampoSucursal
                valor={sucursalId ?? sucursalPorDefecto(sucursal)}
                onCambiar={setSucursalId}
                ayuda="El producto, su stock y sus pedidos quedan en esta sucursal."
                error={errores.sucursal_id}
              />
            )}
            {esNuevo ? (
              <Campo
                etiqueta="Stock inicial"
                name="stock_inicial"
                inputMode="numeric"
                value={v.stock_inicial}
                onChange={(e) => cambiar('stock_inicial', e.target.value.replace(/\D/g, '').slice(0, 9))}
                placeholder="0"
                ayuda="Cuántas unidades de venta tienes hoy. Las ferreterías no ven tu stock."
                error={errores.stock_inicial}
              />
            ) : (
              <InventarioProducto producto={producto} />
            )}
          </Seccion>
        </fieldset>

        <div className="flex flex-col gap-4">
          <fieldset disabled={soloLectura} className="flex min-w-0 flex-col gap-4">
            <Seccion titulo="Estado">
              <Selector
                etiqueta="Visibilidad"
                value={v.activo ? 'activo' : 'inactivo'}
                onChange={(e) => cambiar('activo', e.target.value === 'activo')}
                ayuda={
                  v.activo
                    ? 'Se muestra en la tienda y se puede pedir.'
                    : 'No se muestra en la tienda. Útil mientras completas los datos.'
                }
              >
                <option value="activo">Activo</option>
                <option value="inactivo">Inactivo</option>
              </Selector>
            </Seccion>

            <Seccion titulo="Organización">
              <Selector
                etiqueta="Categoría"
                name="categoria_id"
                value={v.categoria_id}
                onChange={(e) => cambiar('categoria_id', e.target.value)}
                error={errores.categoria_id}
                ayuda={
                  categorias.data?.length === 0
                    ? 'Todavía no hay categorías. Las crea el equipo de S.T.A.R.'
                    : 'Ayuda a que las ferreterías lo encuentren y lo comparen.'
                }
              >
                <option value="">Sin categoría</option>
                {ordenarArbol(categorias.data ?? []).map(({ categoria, ruta }) => (
                  <option key={categoria.id} value={categoria.id}>
                    {ruta}
                  </option>
                ))}
                {/* Si la categoría del producto se desactivó, se muestra igual para no perderla al guardar. */}
                {producto?.categoria_id &&
                  categorias.data &&
                  !categorias.data.some((c) => c.id === producto.categoria_id) && (
                    <option value={producto.categoria_id}>{producto.categoria_nombre} (inactiva)</option>
                  )}
              </Selector>
              <Campo
                etiqueta="Marca"
                name="marca"
                value={v.marca}
                onChange={(e) => cambiar('marca', e.target.value)}
                maxLength={100}
                placeholder="Osblack, Emtop…"
                error={errores.marca}
              />
            </Seccion>
          </fieldset>

          {producto && <FotosProducto producto={producto} soloLectura={soloLectura} />}
          {producto && usuario.permisos.includes('productos:bloquear') && <Moderacion producto={producto} />}
        </div>
      </div>
    </form>
  )
}

// Bloqueo por parte del superadmin. Fuera del fieldset deshabilitado.
function Moderacion({ producto }: { producto: Producto }) {
  const bloquear = useBloquearProducto(producto.id)
  const desbloquear = useDesbloquearProducto(producto.id)
  const [motivo, setMotivo] = useState('')
  const [abierto, setAbierto] = useState(false)

  return (
    <Seccion titulo="Moderación">
      {producto.estado === 'bloqueado' ? (
        <>
          <p className="text-sm text-zinc-700">Bloqueado: {producto.motivo_bloqueo}</p>
          {desbloquear.error && <Alerta tipo="error">{desbloquear.error.message}</Alerta>}
          <Boton type="button" variante="secundario" cargando={desbloquear.isPending} onClick={() => desbloquear.mutate()}>
            Quitar bloqueo
          </Boton>
        </>
      ) : abierto ? (
        <>
          <AreaTexto
            etiqueta="Motivo del bloqueo"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            maxLength={300}
            ayuda="Lo verá la distribuidora en su panel."
            autoFocus
          />
          {bloquear.error && <Alerta tipo="error">{bloquear.error.message}</Alerta>}
          <div className="flex gap-2">
            <Boton
              type="button"
              cargando={bloquear.isPending}
              disabled={!motivo.trim()}
              onClick={() => bloquear.mutate(motivo, { onSuccess: () => setAbierto(false) })}
              className="!bg-red-700 hover:!bg-red-800"
            >
              Bloquear producto
            </Boton>
            <Boton type="button" variante="secundario" onClick={() => setAbierto(false)}>
              Cancelar
            </Boton>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-zinc-600">Sácalo de la tienda si incumple las reglas. La distribuidora no puede quitar el bloqueo.</p>
          <Boton type="button" variante="secundario" onClick={() => setAbierto(true)}>
            Bloquear…
          </Boton>
        </>
      )}
    </Seccion>
  )
}

function InventarioProducto({ producto }: { producto: Producto }) {
  const movs = useMovimientosProducto(producto.id, 10)
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-zinc-700">
        Stock: <strong className="tabular-nums">{formatoMiles(producto.stock)}</strong> {producto.unidad_venta}
        {' · '}
        Mínimo: <strong className="tabular-nums">{formatoMiles(producto.stock_minimo)}</strong>
        {' · '}
        Costo promedio:{' '}
        <strong>{producto.costo_promedio != null ? formatoCOP(producto.costo_promedio) : '—'}</strong>
      </p>
      <p className="text-xs text-zinc-500">Las ferreterías no ven el stock ni el costo. Los ajustes se hacen a mano.</p>
      {movs.data && movs.data.items.length > 0 && (
        <ul className="divide-y divide-zinc-100 text-sm">
          {movs.data.items.map((m) => (
            <li key={m.id} className="flex justify-between gap-2 py-1.5">
              <span>
                {etiquetaMotivo[m.motivo]}{' '}
                <span className="tabular-nums">
                  {m.cantidad > 0 ? '+' : ''}
                  {formatoMiles(m.cantidad)}
                </span>
                <span className="text-zinc-500"> → {formatoMiles(m.stock_resultante)}</span>
              </span>
              <span className="text-xs text-zinc-500">{formatoFechaHora(m.creado_en)}</span>
            </li>
          ))}
        </ul>
      )}
      <Link to={`/stock/movimientos?producto=${producto.id}`} className="text-sm font-medium text-tinta hover:underline">
        Ver historial
      </Link>
    </div>
  )
}

function Seccion({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <Tarjeta className="flex flex-col gap-4 p-5">
      <h2 className="text-sm font-semibold">{titulo}</h2>
      {children}
    </Tarjeta>
  )
}

function Volver() {
  return (
    <Link to="/productos" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
      <ArrowLeft className="size-4" aria-hidden="true" /> Productos
    </Link>
  )
}
