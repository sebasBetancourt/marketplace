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
import { useImportarStock, type VistaImportacion } from '@/features/stock/api'
import { formatoMiles } from '@/lib/formato'

const plantilla = `sku,cantidad,tipo,costo_unitario
ETP-02-1050W,12,conteo,
ETP-03-850W,10,entrada,85000
`

export function ImportarStockPage() {
  const usuario = useUsuario()
  const importar = useImportarStock()
  const [archivo, setArchivo] = useState<File | null>(null)
  const [vista, setVista] = useState<VistaImportacion | null>(null)

  const sucursal = useSucursalActual()
  const [sucursalId, setSucursalId] = useState<number | undefined>(undefined)
  const elegida = sucursalId ?? sucursalPorDefecto(sucursal)

  if (!gestionaEnCuenta(usuario, 'stock:ajustar')) {
    return <Alerta tipo="error">El inventario lo ajusta cada distribuidora desde su panel.</Alerta>
  }

  function previsualizar() {
    if (!archivo) return
    setVista(null)
    importar.mutate({ csv: archivo, aplicar: false, sucursalId: elegida }, { onSuccess: setVista })
  }

  function aplicar() {
    if (!archivo) return
    importar.mutate({ csv: archivo, aplicar: true, sucursalId: elegida }, { onSuccess: setVista })
  }

  const conError = vista?.filas.some((f) => f.error)

  return (
    <>
      <Link to="/stock" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
        <ArrowLeft className="size-4" aria-hidden="true" /> Stock
      </Link>
      <PageHeader titulo="Importar inventario" icono={Upload} />

      <Tarjeta className="flex max-w-2xl flex-col gap-4 p-5">
        <p className="text-sm text-zinc-700">
          Sube un CSV para un conteo masivo o para registrar entradas por compra. La vista previa no cambia nada; Aplicar
          guarda todo o no guarda nada.
        </p>
        <p className="text-sm text-zinc-600">
          Columnas: <code className="text-xs">sku</code>, <code className="text-xs">cantidad</code>,{' '}
          <code className="text-xs">tipo</code> (<code className="text-xs">conteo</code> o <code className="text-xs">entrada</code>
          ), <code className="text-xs">costo_unitario</code> (opcional, en entradas).
        </p>
        <a
          href={`data:text/csv;charset=utf-8,${encodeURIComponent(plantilla)}`}
          download="plantilla-inventario.csv"
          className="text-sm font-medium text-tinta hover:underline"
        >
          Descargar plantilla
        </a>
        <CampoSucursal
          valor={elegida}
          onCambiar={(id) => {
            setSucursalId(id)
            setVista(null)
          }}
          ayuda="Los SKU del archivo se buscan en esta sucursal."
        />
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => {
            setArchivo(e.target.files?.[0] ?? null)
            setVista(null)
          }}
        />
        {importar.isError && <Alerta tipo="error">{importar.error.message}</Alerta>}
        <Boton type="button" disabled={!archivo} cargando={importar.isPending} onClick={previsualizar}>
          Vista previa
        </Boton>
      </Tarjeta>

      {vista && (
        <Tarjeta className="mt-4 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-50 text-xs text-zinc-600">
                <tr>
                  <th className="px-4 py-2.5">Fila</th>
                  <th className="px-4 py-2.5">SKU</th>
                  <th className="px-4 py-2.5">Tipo</th>
                  <th className="px-4 py-2.5 text-right">Actual</th>
                  <th className="px-4 py-2.5 text-right">Nuevo</th>
                  <th className="px-4 py-2.5 text-right">Delta</th>
                  <th className="px-4 py-2.5">Error</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {vista.filas.map((f) => (
                  <tr key={f.fila} className={f.error ? 'bg-red-50' : ''}>
                    <td className="px-4 py-2">{f.fila}</td>
                    <td className="px-4 py-2">{f.sku}</td>
                    <td className="px-4 py-2">{f.tipo}</td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {f.stock_actual != null ? formatoMiles(f.stock_actual) : '—'}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {f.stock_nuevo != null ? formatoMiles(f.stock_nuevo) : '—'}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">
                      {f.delta != null ? `${f.delta > 0 ? '+' : ''}${formatoMiles(f.delta)}` : '—'}
                    </td>
                    <td className="px-4 py-2 text-red-700">{f.error ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="border-t border-zinc-200 p-4">
            <Boton type="button" disabled={!!conError} cargando={importar.isPending} onClick={aplicar}>
              Aplicar
            </Boton>
          </div>
        </Tarjeta>
      )}
    </>
  )
}
