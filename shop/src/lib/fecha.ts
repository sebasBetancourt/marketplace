// Fechas en hora de Colombia, sin importar la zona del navegador o del servidor.
const fechaHora = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Bogota" });
const soloFecha = new Intl.DateTimeFormat("es-CO", { dateStyle: "long", timeZone: "America/Bogota" });

export function formatoFechaHora(iso: string) {
  return fechaHora.format(new Date(iso));
}

export function formatoFecha(iso: string) {
  return soloFecha.format(new Date(iso));
}
