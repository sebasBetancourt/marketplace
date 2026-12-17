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
import { ErrorImportacion, useImportarClientes, type VistaImportacionClientes } from '@/features/clientes/api'
import { CampoSucursal } from '@/features/sucursales/CampoSucursal'
import { sucursalPorDefecto, useSucursalActual } from '@/features/sucursales/contexto'

// Plantilla con datos de ejemplo (no reales). Las columnas son las de la API
// (clientes.ColumnasImportacion).
const plantilla = `tipo_documento,numero,dv,tipo_persona,razon_social,nombre_comercial,responsabilidades,municipio,direccion,telefono,email,email_facturacion,forma_pago,plazo_dias,cupo
NIT,900123456,,juridica,Ferretería Ejemplo SAS,El Tornillo,O-13;O-23,52001,Cra 1 # 2-3,3001112233,compras@ejemplo.test,facturas@ejemplo.test,credito,30,2000000
CC,1085123456,,natural,Pedro Ejemplo,,,"Ipiales, Nariño",Calle 5 # 6-7,3002223344,,,contado,,
`

const textoAccion = {
  crear: { texto: 'Nueva', tono: 'verde' },
  vincular: { texto: 'Ya estaba en S.T.A.R: se vincula', tono: 'gris' },
  actualizar: { texto: 'Se actualiza', tono: 'gris' },
  error: { texto: 'Error', tono: 'rojo' },
} as const

const textoCampo: Record<string, string> = {
  tipo_persona: 'tipo de persona',
  documento: 'documento',
  nombre_comercial: 'nombre comercial',
  responsabilidades: 'responsabilidades',
  municipio: 'municipio',
  email: 'email',
  email_facturacion: 'correo de facturación',
}

export function ImportarClientesPage() {
  const usuario = useUsuario()
  const importar = useImportarClientes()
  const [archivo, setArchivo] = useState<File | null>(null)
  const [autorizado, setAutorizado] = useState(false)
  const [vista, setVista] = useState<VistaImportacionClientes | null>(null)
  const sucursal = useSucursalActual()
  const [sucursalId, setSucursalId] = useState<number | undefined>(undefined)
  const elegida = sucursalId ?? sucursalPorDefecto(sucursal)

  if (!gestionaEnCuenta(usuario, 'clientes:administrar')) {
    return <Alerta tipo="error">Los clientes los importa cada distribuidora desde su panel.</Alerta>
  }

  function enviar(aplicar: boolean) {
    if (!archivo) return
    if (!aplicar) setVista(null)
    importar.mutate(
      { csv: archivo, aplicar, sucursalId: elegida, autorizado },
      {
        onSuccess: setVista,
        onError: (e) => {
          if (e instanceof ErrorImportacion && e.vista) setVista(e.vista)
        },
      },
    )
  }

  function reiniciar() {
    setVista(null)
    importar.reset()
  }

  const r = vista?.resumen
  const aplicada = vista?.aplicada

  return (
    <>
      <Link to="/clientes" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
        <ArrowLeft className="size-4" aria-hidden="true" /> Clientes
      </Link>
      <PageHeader titulo="Importar clientes" icono={Upload} />

      <Tarjeta className="flex max-w-2xl flex-col gap-4 p-5">
        <p className="text-sm text-zinc-700">
          Sube un CSV con tus ferreterías. Si una ya está en S.T.A.R (mismo documento o teléfono), se vincula y solo se
          completan los datos que le falten; los que ya tiene no se cambian. La vista previa no cambia nada; Aplicar guarda
          todo o no guarda nada.
        </p>
        <p className="text-sm text-zinc-600">
          No se crean cuentas en la tienda: después, desde la ficha de cada ferretería, le envías su invitación por WhatsApp.
        </p>
        <a
          href={`data:text/csv;charset=utf-8,${encodeURIComponent(plantilla)}`}
          download="plantilla-clientes.csv"
          className="text-sm font-medium text-tinta hover:underline"
        >
          Descargar plantilla
        </a>
        <details className="text-sm text-zinc-600">
          <summary className="cursor-pointer font-medium text-zinc-800">Qué va en cada columna</summary>
          <ul className="mt-2 flex list-disc flex-col gap-1 pl-5">
            <li>
              <code className="text-xs">tipo_documento</code>: NIT, CC, CE, pasaporte, PEP o PPT (o el código: 31, 13…).
              Si falta y el número parece un NIT, se toma como NIT.
            </li>
            <li>
              <code className="text-xs">numero</code> y <code className="text-xs">dv</code>: el DV es opcional; si lo
              escribes, se revisa.
            </li>
            <li>
              <code className="text-xs">tipo_persona</code>: juridica o natural.
            </li>
            <li>
              <code className="text-xs">responsabilidades</code>: O-13, O-15, O-23, O-47, separadas por punto y coma.
            </li>
            <li>
              <code className="text-xs">municipio</code>: el código DANE (52001) o el nombre; si hay varios con ese nombre,
              escribe también el departamento (“La Unión, Nariño”).
            </li>
            <li>
              <code className="text-xs">razon_social</code>, <code className="text-xs">direccion</code>,{' '}
              <code className="text-xs">telefono</code> y <code className="text-xs">municipio</code> son obligatorios para
              las ferreterías nuevas.
            </li>
            <li>
              <code className="text-xs">forma_pago</code> (contado o credito), <code className="text-xs">plazo_dias</code> y{' '}
              <code className="text-xs">cupo</code>: las condiciones en la sucursal. A crédito sin plazo, el de la sucursal.
              Se fijan solo si tienes el permiso de Cartera.
            </li>
          </ul>
        </details>
        <CampoSucursal
          valor={elegida}
          onCambiar={(id) => {
            setSucursalId(id)
            reiniciar()
          }}
          ayuda="Las ferreterías quedan en los clientes de esta sucursal, con estas condiciones."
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
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={autorizado}
            onChange={(e) => setAutorizado(e.target.checked)}
            className="mt-0.5 size-4 accent-tinta"
          />
          <span>
            Las ferreterías del archivo autorizaron el registro de sus datos.
            <span className="block text-xs text-zinc-500">
              Ley 1581: hasta que cada una acepte la política al crear su cuenta, sus datos solo los usa tu distribuidora.
            </span>
          </span>
        </label>
        {importar.isError && !(importar.error instanceof ErrorImportacion && importar.error.vista) && (
          <Alerta tipo="error">{importar.error.message}</Alerta>
        )}
        <Boton
          type="button"
          variante={vista ? 'secundario' : 'primario'}
          disabled={!archivo || !autorizado}
          cargando={importar.isPending && !vista}
          onClick={() => enviar(false)}
        >
          Vista previa
        </Boton>
      </Tarjeta>

      {vista && r && (
        <Tarjeta className="mt-4 overflow-hidden">
          <div className="flex flex-col gap-2 border-b border-zinc-200 p-4 text-sm">
            {aplicada ? (
              <Alerta tipo="info">
                Listo. Nuevas: {r.crear} · Vinculadas: {r.vincular} · Actualizadas: {r.actualizar}.{' '}
                <Link to="/clientes" className="font-medium underline">
                  Ver clientes
                </Link>
              </Alerta>
            ) : (
              <p>
                Nuevas: <strong>{r.crear}</strong> · Ya estaban en S.T.A.R: <strong>{r.vincular}</strong> · Ya eran tus
                clientes: <strong>{r.actualizar}</strong>
                {r.errores > 0 && (
                  <>
                    {' · '}
                    <strong className="text-red-700">Con error: {r.errores}</strong>
                  </>
                )}
              </p>
            )}
            {r.errores > 0 && (
              <Alerta tipo="error">Corrige las filas con error en el archivo y vuelve a subirlo. No se guardó nada.</Alerta>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-50 text-xs text-zinc-600">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-medium">Fila</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Ferretería</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Qué pasa</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Detalle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {vista.filas.map((f) => {
                  const a = textoAccion[f.accion]
                  return (
                    <tr key={f.fila} className={f.error ? 'bg-red-50' : ''}>
                      <td className="px-4 py-2 tabular-nums">{f.fila}</td>
                      <td className="px-4 py-2">
                        <span className="font-medium">{f.razon_social || '—'}</span>
                        {f.documento && <span className="block text-xs text-zinc-500">{f.documento}</span>}
                      </td>
                      <td className="px-4 py-2">
                        <Insignia tono={a.tono}>{a.texto}</Insignia>
                      </td>
                      <td className="px-4 py-2 text-xs">
                        {f.error && <p className="text-red-700">{f.error}</p>}
                        {f.cambios.length > 0 && (
                          <p className="text-zinc-700">Se completa: {f.cambios.map((c) => textoCampo[c] ?? c).join(', ')}</p>
                        )}
                        {f.condiciones && <p className="text-zinc-700">{f.condiciones}</p>}
                        {f.avisos.map((x) => (
                          <p key={x} className="text-amber-900">
                            {x}
                          </p>
                        ))}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {!aplicada && (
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
