import { useState } from 'react'
import { Check, Copy, MessageCircle, Send } from 'lucide-react'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { useInvitarCliente, type ClienteDetalle } from '@/features/clientes/api'
import { formatoFechaHora } from '@/lib/fecha'
import { urlTienda } from '@/lib/urls'

// Cuenta de la ferretería en la tienda y, si no tiene, su invitación: un
// enlace de un solo uso que se manda por WhatsApp (docs/plan-fase2-clientes.md, D10).
export function TarjetaCuentaTienda({ cliente: c, puedeInvitar }: { cliente: ClienteDetalle; puedeInvitar: boolean }) {
  const invitar = useInvitarCliente(c.id)
  // El token solo se ve al generarlo: después solo queda "invitación enviada".
  const [enlace, setEnlace] = useState<string | null>(null)
  const [copiado, setCopiado] = useState(false)

  function generar() {
    setCopiado(false)
    invitar.mutate(undefined, {
      onSuccess: (r) => setEnlace(`${urlTienda}/registro?invitacion=${encodeURIComponent(r.token)}`),
    })
  }

  async function copiar() {
    if (!enlace) return
    try {
      await navigator.clipboard.writeText(enlace)
      setCopiado(true)
    } catch {
      setCopiado(false)
    }
  }

  const telefono = c.telefono.replace(/\D/g, '')
  const mensaje = enlace
    ? encodeURIComponent(
        `Hola, ${c.razon_social}. Ya puedes hacer tus pedidos en línea en S.T.A.R. Crea tu cuenta aquí (el enlace sirve una vez y vence en 7 días): ${enlace}`,
      )
    : ''

  return (
    <Tarjeta className="p-4 text-sm">
      <h2 className="mb-2 font-semibold">Cuenta en la tienda</h2>
      <p>{c.tiene_cuenta ? 'Tiene cuenta: puede hacer pedidos en línea.' : 'No tiene cuenta todavía.'}</p>

      {!c.tiene_cuenta && c.invitacion && !enlace && (
        <p className="mt-2 text-xs text-zinc-600">
          {c.invitacion.proveedor} le envió una invitación el {formatoFechaHora(c.invitacion.creado_en)}. Vence el{' '}
          {formatoFechaHora(c.invitacion.vence_en)}.
        </p>
      )}

      {!c.tiene_cuenta && puedeInvitar && (
        <div className="mt-3 flex flex-col gap-2">
          {enlace ? (
            <>
              <p className="text-xs text-zinc-600">
                Envíale este enlace. Sirve una sola vez y vence en 7 días; si generas otro, este deja de servir.
              </p>
              <input
                readOnly
                value={enlace}
                aria-label="Enlace de invitación"
                onFocus={(e) => e.target.select()}
                className="w-full rounded-md border border-zinc-300 bg-zinc-50 px-2 py-1.5 font-mono text-xs"
              />
              <div className="flex flex-wrap gap-2">
                <a
                  href={`https://wa.me/${telefono}?text=${mensaje}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-tinta px-3 py-1.5 font-semibold text-white shadow-sm hover:bg-tinta-hover"
                >
                  <MessageCircle className="size-4" aria-hidden="true" /> Enviar por WhatsApp
                </a>
                <Boton variante="secundario" onClick={copiar}>
                  {copiado ? (
                    <>
                      <Check className="mr-1 size-4" aria-hidden="true" /> Copiado
                    </>
                  ) : (
                    <>
                      <Copy className="mr-1 size-4" aria-hidden="true" /> Copiar
                    </>
                  )}
                </Boton>
              </div>
            </>
          ) : (
            <Boton variante="secundario" className="w-fit" cargando={invitar.isPending} onClick={generar}>
              <Send className="mr-1.5 size-4" aria-hidden="true" />
              {c.invitacion ? 'Generar otro enlace' : 'Invitar a la tienda'}
            </Boton>
          )}
          {invitar.isError && <Alerta tipo="error">{invitar.error.message}</Alerta>}
        </div>
      )}

      <p className="mt-3 text-xs text-zinc-500">
        {c.acepta_datos_en
          ? `Aceptó el tratamiento de datos el ${formatoFechaHora(c.acepta_datos_en)}`
          : 'Aún no ha aceptado la política de tratamiento de datos (la registraste tú con su autorización).'}
      </p>
      {c.vinculado_en && <p className="mt-1 text-xs text-zinc-500">Es tu cliente desde el {formatoFechaHora(c.vinculado_en)}</p>}
    </Tarjeta>
  )
}
