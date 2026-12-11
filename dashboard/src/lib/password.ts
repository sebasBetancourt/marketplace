// Contraseña temporal fácil de dictar por teléfono: sin 0/O ni 1/l.
export function generarTemporal() {
  const letras = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  return Array.from(bytes, (b) => letras[b % letras.length]).join('')
}
