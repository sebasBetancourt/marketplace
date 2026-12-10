import { useState, type FormEvent } from 'react'
import { CornerDownRight, LayoutGrid, Plus } from 'lucide-react'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Insignia } from '@/components/ui/Insignia'
import {
  useCategoriasAdmin,
  useCrearCategoria,
  useEditarCategoria,
  type Categoria,
} from '@/features/categorias/api'
import { ordenarArbol, type NodoCategoria } from '@/features/categorias/arbol'
import { esErrorApi } from '@/lib/api/errores'

export function CategoriasPage() {
  const consulta = useCategoriasAdmin()
  const [creando, setCreando] = useState(false)
  const [editandoId, setEditandoId] = useState<number | null>(null)

  const categorias = consulta.data ?? []
  // Solo las principales pueden tener subcategorías (dos niveles).
  const principales = categorias.filter((c) => c.padre_id === null)

  const botonAgregar = (
    <Boton
      onClick={() => {
        setCreando(true)
        setEditandoId(null)
      }}
      className="gap-1.5"
    >
      <Plus className="size-4" aria-hidden="true" /> Agregar categoría
    </Boton>
  )

  if (consulta.isSuccess && categorias.length === 0 && !creando) {
    return (
      <>
        <PageHeader titulo="Categorías" icono={LayoutGrid} />
        <EstadoVacio
          icono={LayoutGrid}
          titulo="Organiza el catálogo en categorías"
          descripcion="Las categorías son las mismas para todas las distribuidoras. Así las ferreterías encuentran y comparan productos parecidos."
          accion={botonAgregar}
        />
      </>
    )
  }

  return (
    <>
      <PageHeader titulo="Categorías" icono={LayoutGrid} acciones={!creando && botonAgregar} />

      {consulta.isError && (
        <div className="mb-4">
          <Alerta tipo="error">No pudimos cargar las categorías. {consulta.error.message}</Alerta>
        </div>
      )}

      {creando && (
        <Tarjeta className="mb-4 p-5">
          <h2 className="mb-4 text-sm font-semibold">Nueva categoría</h2>
          <FormularioCategoria principales={principales} alTerminar={() => setCreando(false)} />
        </Tarjeta>
      )}

      <Tarjeta className="overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-zinc-50 text-xs text-zinc-600">
            <tr>
              <th scope="col" className="px-4 py-2.5 font-medium">Nombre</th>
              <th scope="col" className="px-4 py-2.5 text-right font-medium">Productos</th>
              <th scope="col" className="px-4 py-2.5 font-medium">Estado</th>
              <th scope="col" className="px-4 py-2.5"><span className="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {consulta.isPending && (
              <tr>
                <td colSpan={4} className="px-4 py-3">
                  <div className="h-4 w-1/2 animate-pulse rounded bg-zinc-100" />
                </td>
              </tr>
            )}
            {ordenarArbol(categorias).map((nodo) =>
              editandoId === nodo.categoria.id ? (
                <tr key={nodo.categoria.id} className="bg-zinc-50">
                  <td colSpan={4} className="px-4 py-4">
                    <FormularioCategoria
                      categoria={nodo.categoria}
                      principales={principales}
                      tieneSubcategorias={categorias.some((c) => c.padre_id === nodo.categoria.id)}
                      alTerminar={() => setEditandoId(null)}
                    />
                  </td>
                </tr>
              ) : (
                <Fila
                  key={nodo.categoria.id}
                  nodo={nodo}
                  onEditar={() => {
                    setEditandoId(nodo.categoria.id)
                    setCreando(false)
                  }}
                />
              ),
            )}
          </tbody>
        </table>
      </Tarjeta>
      <p className="mt-3 text-xs text-zinc-500">
        Las categorías no se borran: se desactivan. Una categoría inactiva no aparece en la tienda ni en el selector de
        productos, pero los productos que ya la tenían la conservan.
      </p>
    </>
  )
}

function Fila({ nodo, onEditar }: { nodo: NodoCategoria; onEditar: () => void }) {
  const c = nodo.categoria
  return (
    <tr className="hover:bg-zinc-50">
      <td className="px-4 py-3">
        <span className={`flex items-center gap-1.5 ${nodo.nivel === 1 ? 'pl-5' : 'font-medium'}`}>
          {nodo.nivel === 1 && <CornerDownRight className="size-3.5 text-zinc-400" aria-hidden="true" />}
          <span className={c.activa ? '' : 'text-zinc-500'}>{c.nombre}</span>
        </span>
      </td>
      <td className="px-4 py-3 text-right tabular-nums text-zinc-700">{c.productos}</td>
      <td className="px-4 py-3">
        <Insignia tono={c.activa ? 'verde' : 'gris'}>{c.activa ? 'Activa' : 'Inactiva'}</Insignia>
      </td>
      <td className="px-4 py-3 text-right">
        <button onClick={onEditar} className="text-sm font-medium text-marca-texto hover:underline">
          Editar<span className="sr-only"> {c.nombre}</span>
        </button>
      </td>
    </tr>
  )
}

type PropsFormulario = {
  categoria?: Categoria
  principales: Categoria[]
  tieneSubcategorias?: boolean
  alTerminar: () => void
}

function FormularioCategoria({ categoria, principales, tieneSubcategorias, alTerminar }: PropsFormulario) {
  const crear = useCrearCategoria()
  const editar = useEditarCategoria()
  const [nombre, setNombre] = useState(categoria?.nombre ?? '')
  const [padreId, setPadreId] = useState(categoria?.padre_id ? String(categoria.padre_id) : '')
  const [activa, setActiva] = useState(categoria?.activa ?? true)
  const [errores, setErrores] = useState<{ nombre?: string; padre_id?: string; general?: string }>({})

  const guardando = crear.isPending || editar.isPending
  // Una categoría no puede estar dentro de sí misma, y una con subcategorías no puede ser subcategoría.
  // Solo principales activas (o la que ya tenía, para no perderla al editar).
  const opcionesPadre = principales.filter(
    (p) => p.id !== categoria?.id && (p.activa || p.id === categoria?.padre_id),
  )

  function enviar(e: FormEvent) {
    e.preventDefault()
    if (!nombre.trim()) {
      setErrores({ nombre: 'Escribe el nombre de la categoría' })
      return
    }
    setErrores({})
    const datos = { nombre, padre_id: padreId ? Number(padreId) : null }
    const alFallar = (err: Error) => {
      if (esErrorApi(err) && (err.campo === 'nombre' || err.campo === 'padre_id')) {
        setErrores({ [err.campo]: err.message })
      } else {
        setErrores({ general: err.message })
      }
    }
    if (categoria) {
      editar.mutate({ id: categoria.id, ...datos, activa }, { onSuccess: alTerminar, onError: alFallar })
    } else {
      crear.mutate(datos, { onSuccess: alTerminar, onError: alFallar })
    }
  }

  return (
    <form onSubmit={enviar} noValidate className="flex flex-col gap-3">
      {errores.general && <Alerta tipo="error">{errores.general}</Alerta>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-zinc-800">Nombre</span>
          <input
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            maxLength={100}
            placeholder="Martillos"
            aria-invalid={errores.nombre ? true : undefined}
            autoFocus
            className={`rounded-md border bg-white px-3 py-2 outline-none focus:ring-2 focus:ring-marca/50 ${
              errores.nombre ? 'border-red-500' : 'border-zinc-300 focus:border-marca-texto'
            }`}
          />
          {errores.nombre && <span className="text-xs text-red-600">{errores.nombre}</span>}
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium text-zinc-800">Dentro de</span>
          <select
            value={padreId}
            onChange={(e) => setPadreId(e.target.value)}
            disabled={tieneSubcategorias}
            aria-invalid={errores.padre_id ? true : undefined}
            className={`rounded-md border bg-white px-3 py-2 outline-none focus:ring-2 focus:ring-marca/50 disabled:bg-zinc-100 disabled:text-zinc-500 ${
              errores.padre_id ? 'border-red-500' : 'border-zinc-300 focus:border-marca-texto'
            }`}
          >
            <option value="">Ninguna (es una categoría principal)</option>
            {opcionesPadre.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>
          <span className={`text-xs ${errores.padre_id ? 'text-red-600' : 'text-zinc-500'}`}>
            {errores.padre_id ??
              (tieneSubcategorias
                ? 'Tiene subcategorías, así que es una categoría principal.'
                : 'Elige una principal para crear una subcategoría.')}
          </span>
        </label>
      </div>
      {categoria && (
        <label className="flex items-center gap-2 text-sm text-zinc-700">
          <input type="checkbox" checked={activa} onChange={(e) => setActiva(e.target.checked)} className="size-4 accent-tinta" />
          Activa (se muestra en la tienda y en el selector de productos)
        </label>
      )}
      <div className="flex gap-2">
        <Boton type="submit" cargando={guardando}>
          {categoria ? 'Guardar' : 'Crear categoría'}
        </Boton>
        <Boton type="button" variante="secundario" onClick={alTerminar}>
          Cancelar
        </Boton>
      </div>
    </form>
  )
}
