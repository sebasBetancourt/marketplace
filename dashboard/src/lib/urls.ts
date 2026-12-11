// Dirección de la tienda pública (otro sitio). En producción se define con
// VITE_TIENDA_URL al compilar; en local es el `pnpm dev` de shop/.
export const urlTienda = (import.meta.env.VITE_TIENDA_URL ?? 'http://localhost:3000').replace(/\/$/, '')

// Las fotos viven en la API (/archivos/…). El panel las pide por el proxy /api.
export function urlArchivo(url: string | null | undefined) {
  if (!url) return undefined
  if (url.startsWith('http') || url.startsWith('/api/')) return url
  return `/api${url}`
}
