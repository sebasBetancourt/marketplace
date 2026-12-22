import type { components } from '@/lib/api/schema'

type CuerpoError = components['schemas']['Error']

// Error de la API con el formato único: {"error": {"code", "message", "campo"}}.
export class ErrorApi extends Error {
  readonly status: number
  readonly codigo: string
  readonly campo?: string

  constructor(status: number, codigo: string, mensaje: string, campo?: string) {
    super(mensaje)
    this.name = 'ErrorApi'
    this.status = status
    this.codigo = codigo
    this.campo = campo
  }
}

// llamar convierte la respuesta de openapi-fetch en datos o en un ErrorApi,
// para que TanStack Query y los formularios trabajen con excepciones normales.
export async function llamar<T>(
  peticion: Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  let res: Awaited<typeof peticion>
  try {
    res = await peticion
  } catch {
    throw new ErrorApi(0, 'sin_conexion', 'No hay conexión con el servidor. Revisa tu internet.')
  }
  if (res.response.ok) {
    return res.data as T
  }
  const cuerpo = res.error as Partial<CuerpoError> | undefined
  throw new ErrorApi(
    res.response.status,
    cuerpo?.error?.code ?? 'error_desconocido',
    cuerpo?.error?.message ?? 'Ocurrió un error. Intenta de nuevo.',
    cuerpo?.error?.campo,
  )
}

export function esErrorApi(e: unknown, status?: number): e is ErrorApi {
  return e instanceof ErrorApi && (status === undefined || e.status === status)
}

// llamarFetch: lo mismo para un fetch a mano (subir archivos en multipart, que
// openapi-fetch no arma).
export async function llamarFetch<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T
  const cuerpo = await res.json().catch(() => null)
  if (!res.ok) {
    throw new ErrorApi(
      res.status,
      cuerpo?.error?.code ?? 'error_desconocido',
      cuerpo?.error?.message ?? 'Ocurrió un error. Intenta de nuevo.',
      cuerpo?.error?.campo,
    )
  }
  return cuerpo as T
}
