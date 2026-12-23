import { useState } from 'react'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { formatoDia } from '@/features/cartera/textos'
import { esErrorApi } from '@/lib/api/errores'
import { aCentesimas, deCentesimas, porcentaje, useConfigMora, useConfigurarMoraSucursal, type ConfigMora } from '@/features/mora/api'

// Mora y prueba de entrega de una sucursal (fase 10). Todo arranca apagado.
export function TarjetaMoraSucursal({ sucursalId }: { sucursalId: number }) {
  const consulta = useConfigMora()
  const conf = consulta.data?.sucursales.find((s) => s.sucursal_id === sucursalId)
  if (!consulta.data || !conf) return null
  return <Formulario key={`${conf.tasa_mora_mensual}-${conf.dias_perdida_bono}-${conf.foto_entrega_obligatoria}`} conf={conf} usura={consulta.data.usura} />
}

function Formulario({ conf, usura }: { conf: ConfigMora['sucursales'][number]; usura: ConfigMora['usura'] }) {
  const guardar = useConfigurarMoraSucursal(conf.sucursal_id)
  const [tasa, setTasa] = useState(conf.tasa_mora_mensual ? deCentesimas(conf.tasa_mora_mensual) : '')
  const [dias, setDias] = useState(conf.dias_perdida_bono ? String(conf.dias_perdida_bono) : '')
  const [foto, setFoto] = useState(conf.foto_entrega_obligatoria)
  const [error, setError] = useState<{ campo?: string; mensaje: string } | null>(null)
  const centesimas = tasa.trim() === '' ? 0 : aCentesimas(tasa)
  const nDias = dias.trim() === '' ? 0 : Number(dias)
  const cambiado =
    centesimas !== conf.tasa_mora_mensual || nDias !== conf.dias_perdida_bono || foto !== conf.foto_entrega_obligatoria

  function enviar() {
    setError(null)
    if (centesimas === null) return setError({ campo: 'tasa_mora_mensual', mensaje: 'Escribe la tasa mensual, por ejemplo 1,5' })
    if (!Number.isInteger(nDias) || nDias < 0 || nDias > 365)
      return setError({ campo: 'dias_perdida_bono', mensaje: 'Los días van entre 0 y 365' })
    guardar.mutate(
      { tasa_mora_mensual: centesimas, dias_perdida_bono: nDias, foto_entrega_obligatoria: foto },
      { onError: (e) => setError({ campo: esErrorApi(e) ? e.campo : undefined, mensaje: e.message }) },
    )
  }

  return (
    <Tarjeta className="mt-6 p-5">
      <h2 className="mb-1 text-sm font-semibold">Mora y entregas</h2>
      <p className="mb-4 text-sm text-zinc-600">
        Los intereses se proponen solos sobre las cuentas vencidas y alguien de cartera los aprueba. Déjalo en blanco para no
        cobrar.
      </p>
      <p className="mb-4 text-xs text-zinc-600">
        {usura
          ? `Tasa de usura vigente desde el ${formatoDia(usura.vigente_desde)}: ${porcentaje(usura.tasa_ea)} efectivo anual, que equivale a ${porcentaje(usura.tasa_mensual)} mensual. La mora nunca la supera.`
          : 'Todavía no hay tasa de usura registrada: hasta que la plataforma la registre no se pueden cobrar intereses.'}
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo
          etiqueta="Interés de mora (% mensual)"
          inputMode="decimal"
          placeholder="Sin intereses"
          value={tasa}
          onChange={(e) => setTasa(e.target.value)}
          disabled={!usura && !conf.tasa_mora_mensual}
          ayuda="Interés simple por cada día vencido. En cada cliente puedes poner otra."
          error={error?.campo === 'tasa_mora_mensual' ? error.mensaje : undefined}
        />
        <Campo
          etiqueta="Pierde el bono a los (días vencida)"
          inputMode="numeric"
          placeholder="No se pierde"
          value={dias}
          onChange={(e) => setDias(e.target.value.replace(/\D/g, ''))}
          ayuda="El bono que ganó con ese pedido. La ferretería ve el aviso 5 días antes."
          error={error?.campo === 'dias_perdida_bono' ? error.mensaje : undefined}
        />
      </div>
      <label className="mt-4 flex items-start gap-2 text-sm text-zinc-800">
        <input type="checkbox" className="mt-0.5" checked={foto} onChange={(e) => setFoto(e.target.checked)} />
        <span>
          Pedir foto para marcar un pedido como entregado
          <span className="block text-xs text-zinc-500">La toma quien entrega, o el transportista desde el enlace de la guía.</span>
        </span>
      </label>
      {error && !['tasa_mora_mensual', 'dias_perdida_bono'].includes(error.campo ?? '') && (
        <div className="mt-3">
          <Alerta tipo="error">{error.mensaje}</Alerta>
        </div>
      )}
      <div className="mt-4">
        <Boton variante="secundario" cargando={guardar.isPending} disabled={!cambiado} onClick={enviar}>
          Guardar mora y entregas
        </Boton>
      </div>
    </Tarjeta>
  )
}
