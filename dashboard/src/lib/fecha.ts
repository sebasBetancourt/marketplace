// Fechas en hora de Colombia, sin importar la zona del navegador.
const fechaHora = new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' })

export function formatoFechaHora(iso: string) {
  return fechaHora.format(new Date(iso))
}
