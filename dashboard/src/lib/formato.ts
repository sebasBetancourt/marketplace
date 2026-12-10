const pesos = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 })
const miles = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 })

// "$ 9.300". Los montos vienen en pesos enteros desde la API.
export function formatoCOP(valor: number) {
  return pesos.format(valor)
}

// "9.300", para mostrar mientras se escribe un precio.
export function formatoMiles(valor: number) {
  return miles.format(valor)
}

// Precio con el IVA sumado, redondeado al peso.
export function conIva(precio: number, ivaPct: number) {
  return Math.round(precio * (1 + ivaPct / 100))
}
