import { useState } from 'react'
import { ArrowLeft, Upload } from 'lucide-react'
import { Link } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import { CampoSucursal } from '@/features/sucursales/CampoSucursal'
import { sucursalPorDefecto, useSucursalActual } from '@/features/sucursales/contexto'
import { useImportarProductos, type ResultadoImportacion } from '@/features/productos/api'

const plantilla = `sku,nombre,descripcion,marca,unidad_venta,categoria,precio,iva_pct,activo
ETP-02-1050W,Rotomartillo 32 mm industrial EMTOP 1050W/120V,Rotomartillo industrial de 32 mm,EMTOP,unidad,Rotomartillos y demoledores,310000,0,true
`

export function ImportarProductosPage() {
  const usuario = useUsuario()
  const importar = useImportarProductos()
  const [archivo, setArchivo] = useState<File | null>(null)
  const [resultado, setResultado] = useState<ResultadoImportacion | null>(null)

  const sucursal = useSucursalActual()
  const [sucursalId, setSucursalId] = useState<number | undefined>(undefined)

  if (!gestionaEnCuenta(usuario, 'productos:editar')) {
    return <Alerta tipo="error">Los productos los sube cada distribuidora desde su panel.</Alerta>
  }

  function enviar() {
    if (!archivo) return
    setResultado(null)
    importar.mutate({ csv: archivo, sucursalId: sucursalId ?? sucursalPorDefecto(sucursal) }, { onSuccess: setResultado })
  }

  return (
    <>
      <Link to="/productos" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
        <ArrowLeft className="size-4" aria-hidden="true" /> Productos
      </Link>
      <PageHeader titulo="Importar productos" icono={Upload} />

      <Tarjeta className="flex max-w-2xl flex-col gap-4 p-5">
        <p className="text-sm text-zinc-700">
          Sube un CSV con tus productos. Si el SKU ya existe, se actualiza; si no, se crea. El precio es en pesos{' '}
          <strong>sin IVA</strong> y no se muestra en la tienda si en Mi distribuidora los precios están ocultos. La
          categoría debe coincidir con una que ya exista.
        </p>
        <p className="text-sm text-zinc-600">
          Columnas: <code className="text-xs">sku</code>, <code className="text-xs">nombre</code>,{' '}
          <code className="text-xs">descripcion</code>, <code className="text-xs">marca</code>,{' '}
          <code className="text-xs">unidad_venta</code>, <code className="text-xs">categoria</code>,{' '}
          <code className="text-xs">precio</code>, <code className="text-xs">iva_pct</code> (0, 5 o 19),{' '}
          <code className="text-xs">activo</code>. Máximo 400 filas. Las fotos se suben después, en cada ficha.
        </p>
        <a
          href={`data:text/csv;charset=utf-8,${encodeURIComponent(plantilla)}`}
          download="plantilla-productos.csv"
          className="text-sm font-medium text-tinta hover:underline"
        >
          Descargar plantilla
        </a>
        <CampoSucursal
          valor={sucursalId ?? sucursalPorDefecto(sucursal)}
          onCambiar={setSucursalId}
          ayuda="Los productos del archivo se crean o actualizan en esta sucursal (por SKU)."
        />
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => {
            setArchivo(e.target.files?.[0] ?? null)
            setResultado(null)
          }}
        />
        {importar.isError && <Alerta tipo="error">{importar.error.message}</Alerta>}
        <Boton type="button" disabled={!archivo} cargando={importar.isPending} onClick={enviar}>
          Importar CSV
        </Boton>
      </Tarjeta>

      {resultado && (
        <Tarjeta className="mt-4 max-w-2xl p-5">
          <p className="text-sm text-zinc-800">
            Creados: <strong>{resultado.creados}</strong>
            {' · '}
            Actualizados: <strong>{resultado.actualizados}</strong>
            {resultado.errores.length > 0 && (
              <>
                {' · '}
                Con error: <strong>{resultado.errores.length}</strong>
              </>
            )}
          </p>
          {resultado.errores.length > 0 && (
            <ul className="mt-3 max-h-64 overflow-auto text-sm text-red-800">
              {resultado.errores.map((e) => (
                <li key={`${e.fila}-${e.sku}`}>
                  Fila {e.fila}
                  {e.sku ? ` (${e.sku})` : ''}: {e.mensaje}
                </li>
              ))}
            </ul>
          )}
        </Tarjeta>
      )}
    </>
  )
}
