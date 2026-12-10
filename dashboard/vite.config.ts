import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'

// Las cabeceras de seguridad viven en vercel.json (las aplica el hosting en
// producción). `pnpm preview` usa las mismas para probar el build en local.
// En `pnpm dev` no se aplican: el HMR de Vite necesita scripts inline.
type ReglaVercel = { source: string; headers: { key: string; value: string }[] }
const vercel = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')) as {
  headers: ReglaVercel[]
}
const cabecerasSeguridad = Object.fromEntries(
  vercel.headers
    .find((regla) => regla.source === '/(.*)')!
    .headers.filter((h) => h.key !== 'Strict-Transport-Security') // en local no hay HTTPS
    .map((h) => [h.key, h.value]),
)

// API_URL permite apuntar a otra API local (por defecto, la de `make run`).
const proxyApi = {
  '/api': {
    target: process.env.API_URL ?? 'http://localhost:8080',
    rewrite: (path: string) => path.replace(/^\/api/, ''),
  },
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    // En desarrollo el dashboard habla con la API como /api/... en el mismo origen,
    // así las cookies de sesión funcionan igual que en producción.
    proxy: proxyApi,
  },
  preview: {
    port: 4173,
    headers: cabecerasSeguridad,
    proxy: proxyApi,
  },
})
