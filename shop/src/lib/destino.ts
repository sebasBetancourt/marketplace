// destinoSeguro valida el parámetro ?desde= para volver a donde estaba la
// persona después de ingresar. Solo acepta rutas internas: si no, alguien
// podría armar un enlace de login que la lleve a un sitio falso
// (/ingresar?desde=https://sitio-falso.com) — un "open redirect".
export function destinoSeguro(desde: string | null | undefined): string {
  if (!desde || !desde.startsWith("/") || desde.startsWith("//") || desde.startsWith("/\\")) return "/";
  if (desde.startsWith("/ingresar") || desde.startsWith("/registro")) return "/";
  return desde;
}
