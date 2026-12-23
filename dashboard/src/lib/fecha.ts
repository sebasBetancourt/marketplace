// Fechas en hora de Colombia, sin importar la zona del navegador.
const fechaHora = new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' })

export function formatoFechaHora(iso: string) {
  return fechaHora.format(new Date(iso))
}

// "hace 5 min", "hace 3 h", "ayer", "hace 4 días"; más de una semana, la fecha.
const corta = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', timeZone: 'America/Bogota' })
export function haceCuanto(iso: string, ahora = Date.now()) {
  const min = Math.round((ahora - Date.parse(iso)) / 60_000)
  if (min < 1) return 'ahora'
  if (min < 60) return `hace ${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return `hace ${h} h`
  const d = Math.round(h / 24)
  if (d === 1) return 'ayer'
  if (d < 7) return `hace ${d} días`
  return corta.format(new Date(iso))
}
