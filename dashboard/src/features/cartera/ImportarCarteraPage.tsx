import { useState } from 'react'
import { ArrowLeft, Upload } from 'lucide-react'
import { Link } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Insignia } from '@/components/ui/Insignia'
import { useUsuario } from '@/features/auth/contexto'
import { gestionaEnCuenta } from '@/features/auth/permisos'
import { ErrorImportacionCartera, useImportarCartera, type VistaImportacionCartera } from '@/features/cartera/api'
import { CampoSucursal } from '@/features/sucursales/CampoSucursal'
import { sucursalPorDefecto, useSucursalActual } from '@/features/sucursales/contexto'
import { formatoCOP } from '@/lib/formato'

// Plantilla con datos de ejemplo (no reales). Columnas: las de la API (cartera.ColumnasCartera).
const plantilla = `tipo,documento,telefono,numero_factura,fecha,vence_en,saldo
factura,900123456,,FV-1520,2026-09-15,2026-10-15,1250000
factura,,3001112233,FV-1533,2026-10-02,2026-11-01,480000
saldo_a_favor,1085123456,,,,,35000
`

const textoAccion = {
  crear: { texto: 'Se importa', tono: 'verde' },
  omitir: { texto: 'Ya estaba', tono: 'gris' },
  error: { texto: 'Error', tono: 'rojo' },
} as const

// Cartera inicial: facturas pendientes y saldos a favor de Siscontri a la fecha de corte.
export function ImportarCarteraPage() {
  const usuario = useUsuario()
  const importar = useImportarCartera()
  const [archivo, setArchivo] = useState<File | null>(null)
  const [vista, setVista] = useState<VistaImportacionCartera | null>(null)
  const sucursal = useSucursalActual()
  const [sucursalId, setSucursalId] = useState<number | undefined>(undefined)
  const elegida = sucursalId ?? sucursalPorDefecto(sucursal)

  if (!gestionaEnCuenta(usuario, 'cartera:gestionar')) {
    return <Alerta tipo="error">La cartera inicial la importa cada distribuidora desde su panel.</Alerta>
  }

  function enviar(aplicar: boolean) {
    if (!archivo) return
    if (!aplicar) setVista(null)
    importar.mutate(
      { csv: archivo, aplicar, sucursalId: elegida },
      {
        onSuccess: setVista,
        onError: (e) => {
          if (e instanceof ErrorImportacionCartera && e.vista) setVista(e.vista)
        },
      },
    )
  }

  function reiniciar() {
    setVista(null)
    importar.reset()
  }

  const r = vista?.resumen

  return (
    <>
      <Link to="/cartera" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
        <ArrowLeft className="size-4" aria-hidden="true" /> Cartera
      </Link>
      <PageHeader titulo="Importar cartera inicial" icono={Upload} />

      <Tarjeta className="flex max-w-2xl flex-col gap-4 p-5">
        <p className="text-sm text-zinc-700">
          Sube las facturas pendientes y los saldos a favor que tienes en Siscontri a la fecha de corte. Entran con su saldo
          pendiente y no se envían a la DIAN. Las ferreterías deben estar en tus clientes de la sucursal (impórtalas antes en
          Clientes). La vista previa no cambia nada; Aplicar guarda todo o no guarda nada. Si subes el mismo archivo otra
          vez, lo que ya se importó se omite.
        </p>
        <a
          href={`data:text/csv;charset=utf-8,${encodeURIComponent(plantilla)}`}
          download="plantilla-cartera.csv"
          className="text-sm font-medium text-tinta hover:underline"
        >
          Descargar plantilla
        </a>
        <details className="text-sm text-zinc-600">
          <summary className="cursor-pointer font-medium text-zinc-800">Qué va en cada columna</summary>
          <ul className="mt-2 flex list-disc flex-col gap-1 pl-5">
            <li>
              <code className="text-xs">tipo</code>: factura o saldo_a_favor.
            </li>
            <li>
              <code className="text-xs">documento</code> (NIT o cédula, con o sin DV) o <code className="text-xs">telefono</code>:
              para encontrar la ferretería.
            </li>
            <li>
              <code className="text-xs">numero_factura</code>, <code className="text-xs">fecha</code> y{' '}
              <code className="text-xs">vence_en</code> (AAAA-MM-DD o DD/MM/AAAA): solo en facturas. La fecha no puede ser
              posterior a la fecha de corte de la sucursal.
            </li>
            <li>
              <code className="text-xs">saldo</code>: lo que falta por pagar (o el saldo a favor), en pesos.
            </li>
          </ul>
        </details>
        <CampoSucursal
          valor={elegida}
          onCambiar={(id) => {
            setSucursalId(id)
            reiniciar()
          }}
          ayuda="La cartera queda en esta sucursal."
        />
        <input
          type="file"
          accept=".csv,text/csv"
          aria-label="Archivo CSV"
          onChange={(e) => {
            setArchivo(e.target.files?.[0] ?? null)
            reiniciar()
          }}
        />
        {importar.isError && !(importar.error instanceof ErrorImportacionCartera && importar.error.vista) && (
          <Alerta tipo="error">{importar.error.message}</Alerta>
        )}
        <Boton
          type="button"
          variante={vista ? 'secundario' : 'primario'}
          disabled={!archivo}
          cargando={importar.isPending && !vista}
          onClick={() => enviar(false)}
        >
          Vista previa
        </Boton>
      </Tarjeta>

      {vista && r && (
        <Tarjeta className="mt-4 overflow-hidden">
          <div className="flex flex-col gap-2 border-b border-zinc-200 p-4 text-sm">
            {vista.aplicada ? (
              <Alerta tipo="info">
                Listo. Facturas: {r.facturas} ({formatoCOP(r.total_facturas)}) · Saldos a favor: {r.saldos_favor} (
                {formatoCOP(r.total_favor)}).{' '}
                <Link to="/cartera" className="font-medium underline">
                  Ver cartera
                </Link>
              </Alerta>
            ) : (
              <p>
                Facturas: <strong>{r.facturas}</strong> ({formatoCOP(r.total_facturas)}) · Saldos a favor:{' '}
                <strong>{r.saldos_favor}</strong> ({formatoCOP(r.total_favor)}) · Ya importadas: <strong>{r.omitidas}</strong>
                {r.errores > 0 && (
                  <>
                    {' · '}
                    <strong className="text-red-700">Con error: {r.errores}</strong>
                  </>
                )}
              </p>
            )}
            {r.errores > 0 && <Alerta tipo="error">Corrige las filas con error y vuelve a subir el archivo. No se guardó nada.</Alerta>}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-50 text-xs text-zinc-600">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-medium">Fila</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Ferretería</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Qué es</th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">Saldo</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Qué pasa</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {vista.filas.map((f) => {
                  const a = textoAccion[f.accion]
                  return (
                    <tr key={f.fila} className={f.error ? 'bg-red-50' : ''}>
                      <td className="px-4 py-2 tabular-nums">{f.fila}</td>
                      <td className="px-4 py-2">{f.cliente ?? '—'}</td>
                      <td className="px-4 py-2">
                        {f.tipo === 'saldo_a_favor' ? 'Saldo a favor' : `Factura ${f.numero_factura ?? ''}`}
                        {f.vence_en && <span className="block text-xs text-zinc-500">Vence {f.vence_en}</span>}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">{f.saldo > 0 ? formatoCOP(f.saldo) : '—'}</td>
                      <td className="px-4 py-2 text-xs">
                        <Insignia tono={a.tono}>{a.texto}</Insignia>
                        {f.error && <p className="mt-1 text-red-700">{f.error}</p>}
                        {f.aviso && <p className="mt-1 text-zinc-600">{f.aviso}</p>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {!vista.aplicada && (
            <div className="border-t border-zinc-200 p-4">
              <Boton type="button" disabled={r.errores > 0} cargando={importar.isPending} onClick={() => enviar(true)}>
                Aplicar
              </Boton>
            </div>
          )}
        </Tarjeta>
      )}
    </>
  )
}
