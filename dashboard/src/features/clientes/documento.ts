import type { FormaPago, Responsabilidad } from '@/features/clientes/api'

// Pesos de la DIAN para el dígito de verificación, de derecha a izquierda.
// Igual que platform/documento en la API, que es la que decide: esto solo lo
// muestra mientras se escribe.
const pesos = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71]

// Número limpio como lo guarda la API: sin puntos, espacios, DV pegado ni ceros a la izquierda.
export function limpiarNumero(texto: string) {
  return texto.replace(/[.,\s]/g, '').split('-')[0].replace(/^0+/, '')
}

export function digitoVerificacion(nit: string): number | null {
  if (!/^\d{1,15}$/.test(nit)) return null
  let suma = 0
  for (let i = 0; i < nit.length; i++) suma += Number(nit[nit.length - 1 - i]) * pesos[i]
  const r = suma % 11
  return r < 2 ? r : 11 - r
}

export const tiposDocumento: { valor: string; texto: string }[] = [
  { valor: '31', texto: 'NIT' },
  { valor: '13', texto: 'Cédula de ciudadanía' },
  { valor: '22', texto: 'Cédula de extranjería' },
  { valor: '41', texto: 'Pasaporte' },
  { valor: '42', texto: 'Documento extranjero' },
  { valor: '47', texto: 'PEP' },
  { valor: '48', texto: 'PPT (Permiso por Protección Temporal)' },
]

export const responsabilidades: { valor: Responsabilidad; texto: string; ayuda: string }[] = [
  { valor: 'O-13', texto: 'Gran contribuyente', ayuda: 'Designado así por la DIAN.' },
  { valor: 'O-15', texto: 'Autorretenedor', ayuda: 'Se practica a sí mismo la retención en la fuente.' },
  { valor: 'O-23', texto: 'Agente de retención de IVA', ayuda: 'Retiene IVA a sus proveedores.' },
  { valor: 'O-47', texto: 'Régimen simple de tributación', ayuda: 'Inscrito en el régimen SIMPLE.' },
]

// Nombres de lo que falta para facturar (DatosFiscales.faltantes).
export const textoFaltante: Record<string, string> = {
  tipo_persona: 'tipo de persona',
  documento: 'documento',
  municipio: 'municipio',
  email_facturacion: 'correo de facturación',
}

export function nombreTipoDocumento(codigo: string | null) {
  return tiposDocumento.find((t) => t.valor === codigo)?.texto ?? 'Documento'
}

// "A crédito · 30 días" o "De contado".
export function resumenCondicion(c: { forma_pago: FormaPago; plazo_dias: number | null }) {
  return c.forma_pago === 'credito' ? `A crédito · ${c.plazo_dias} días` : 'De contado'
}
