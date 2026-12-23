// "3 dic – 10 dic", "desde 3 dic": el resumen de un filtro de fechas.
const corta = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', timeZone: 'UTC' })
export function textoRango(desde: string, hasta: string) {
  const f = (s: string) => corta.format(new Date(s))
  if (desde && hasta) return desde === hasta ? f(desde) : `${f(desde)} – ${f(hasta)}`
  if (desde) return `desde ${f(desde)}`
  if (hasta) return `hasta ${f(hasta)}`
  return ''
}
