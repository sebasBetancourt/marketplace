import createClient from 'openapi-fetch'
import type { paths } from '@/lib/api/schema'

// Cliente tipado desde api/openapi/openapi.yaml. Regenerar con `pnpm gen:api`.
// credentials: 'include' envía la cookie de sesión que pone la API.
export const api = createClient<paths>({
  baseUrl: '/api',
  credentials: 'include',
})
