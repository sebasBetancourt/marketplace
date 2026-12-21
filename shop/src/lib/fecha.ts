// Fechas en hora de Colombia, sin importar la zona del navegador o del servidor.
const fechaHora = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Bogota" });
const soloFecha = new Intl.DateTimeFormat("es-CO", { dateStyle: "long", timeZone: "America/Bogota" });

export function formatoFechaHora(iso: string) {
  return fechaHora.format(new Date(iso));
}

export function formatoFecha(iso: string) {
  return soloFecha.format(new Date(iso));
}

// Días sin hora (vencimientos, fechas de pago): la API los manda a medianoche
// UTC; se muestran en UTC para que no se corran un día.
const dia = new Intl.DateTimeFormat("es-CO", { dateStyle: "long", timeZone: "UTC" });

export function formatoDia(iso: string) {
  return dia.format(new Date(iso));
}
