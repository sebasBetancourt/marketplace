import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@/lib/api/schema'
import { api } from '@/lib/api/client'
import { ErrorApi, llamar } from '@/lib/api/errores'
import { useSucursalActual } from '@/features/sucursales/contexto'

export type ClienteFila = components['schemas']['ClienteFila']
export type ClienteDetalle = components['schemas']['ClienteDetalle']
export type DatosCliente = components['schemas']['DatosCliente']
export type OrigenCliente = components['schemas']['OrigenCliente']
export type DatosFiscales = components['schemas']['DatosFiscales']
export type DatosFiscalesEntrada = components['schemas']['DatosFiscalesEntrada']
export type CondicionesCliente = components['schemas']['CondicionesCliente']
export type Municipio = components['schemas']['Municipio']
export type Responsabilidad = components['schemas']['Responsabilidad']
export type FormaPago = components['schemas']['FormaPago']
// Filtros de la lista que se combinan con la pestaña de origen.
export type FiltroCliente = 'credito' | 'bloqueado' | 'fiscal'
export type DatosCondiciones = { sucursal_id: number; forma_pago: FormaPago; plazo_dias: number | null; cupo: number | null }
export type DatosBloqueo = { sucursal_id: number; bloqueado: boolean; motivo?: string }
export type NuevoCliente = DatosCliente & {
  autorizado: boolean
  // Sucursal en cuyo "Mis clientes" queda. Sin ella, la principal.
  sucursal_id?: number
  cuenta?: { nombre: string; email?: string; celular?: string; password_temporal: string }
}

export const POR_PAGINA = 50

// Las condiciones se combinan (por ejemplo, a crédito y con datos fiscales incompletos).
export function useClientes(f: { q?: string; origen?: OrigenCliente; condiciones?: FiltroCliente[]; pagina?: number }) {
  const { parametro: sucursal } = useSucursalActual()
  return useQuery({
    queryKey: ['clientes', f, sucursal],
    queryFn: () =>
      llamar(
        api.GET('/clientes', {
          params: {
            query: {
              q: f.q || undefined,
              origen: f.origen,
              credito: f.condiciones?.includes('credito') || undefined,
              bloqueado: f.condiciones?.includes('bloqueado') || undefined,
              fiscal: f.condiciones?.includes('fiscal') ? 'incompleto' : undefined,
              pagina: f.pagina,
              por_pagina: POR_PAGINA,
              sucursal,
            },
          },
        }),
      ),
    placeholderData: keepPreviousData,
  })
}

export function useCliente(id: number) {
  return useQuery({
    queryKey: ['cliente', id],
    queryFn: () => llamar(api.GET('/clientes/{id}', { params: { path: { id } } })),
  })
}

export function useCrearCliente() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: NuevoCliente) => llamar(api.POST('/clientes', { body })),
    onSuccess: (r) => {
      queryClient.setQueryData(['cliente', r.cliente.id], r.cliente)
      void queryClient.invalidateQueries({ queryKey: ['clientes'] })
    },
  })
}

// Las tres ediciones de la ficha devuelven el cliente completo.
function useEdicionCliente<T>(id: number, llamada: (body: T) => Promise<ClienteDetalle>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: llamada,
    onSuccess: (c) => {
      queryClient.setQueryData(['cliente', id], c)
      void queryClient.invalidateQueries({ queryKey: ['clientes'] })
    },
  })
}

export function useEditarFiscal(id: number) {
  return useEdicionCliente(id, (body: DatosFiscalesEntrada) =>
    llamar(api.PUT('/clientes/{id}/fiscal', { params: { path: { id } }, body })),
  )
}

export function useEditarCondiciones(id: number) {
  return useEdicionCliente(id, (body: DatosCondiciones) =>
    llamar(api.PUT('/clientes/{id}/condiciones', { params: { path: { id } }, body })),
  )
}

export function useBloqueoCliente(id: number) {
  return useEdicionCliente(id, (body: DatosBloqueo) =>
    llamar(api.POST('/clientes/{id}/bloqueo', { params: { path: { id } }, body })),
  )
}

// Búsqueda de municipios (DIVIPOLA). Con menos de 2 letras no consulta.
export function useMunicipios(q: string) {
  const texto = q.trim()
  return useQuery({
    queryKey: ['municipios', texto.toLowerCase()],
    queryFn: () => llamar(api.GET('/municipios', { params: { query: { q: texto } } })),
    enabled: texto.length >= 2,
    staleTime: 24 * 60 * 60 * 1000,
    placeholderData: keepPreviousData,
  })
}

export type VistaImportacionClientes = components['schemas']['VistaImportacionClientes']

// Error al importar: con filas con error al aplicar, la API devuelve la vista para mostrarlas.
export class ErrorImportacion extends ErrorApi {
  readonly vista: VistaImportacionClientes | null
  constructor(status: number, codigo: string, mensaje: string, campo: string | undefined, vista: VistaImportacionClientes | null) {
    super(status, codigo, mensaje, campo)
    this.vista = vista
  }
}

export function useImportarClientes() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (v: { csv: File; aplicar: boolean; sucursalId?: number; autorizado: boolean }) => {
      const body = new FormData()
      body.append('csv', v.csv)
      if (v.sucursalId) body.append('sucursal_id', String(v.sucursalId))
      body.append('autorizado', v.autorizado ? 'true' : 'false')
      let res: Response
      try {
        res = await fetch(`/api/clientes/importar?aplicar=${v.aplicar ? 'true' : 'false'}`, {
          method: 'POST',
          body,
          credentials: 'include',
        })
      } catch {
        throw new ErrorApi(0, 'sin_conexion', 'No hay conexión con el servidor. Revisa tu internet.')
      }
      const cuerpo = await res.json().catch(() => null)
      if (!res.ok) {
        throw new ErrorImportacion(
          res.status,
          cuerpo?.error?.code ?? 'error_desconocido',
          cuerpo?.error?.message ?? 'Ocurrió un error. Intenta de nuevo.',
          cuerpo?.error?.campo,
          cuerpo?.vista ?? null,
        )
      }
      return cuerpo as VistaImportacionClientes
    },
    onSuccess: (_r, v) => {
      if (v.aplicar) void queryClient.invalidateQueries({ queryKey: ['clientes'] })
    },
  })
}

// Genera el enlace de invitación a la tienda (el token se ve una sola vez).
export function useInvitarCliente(id: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => llamar(api.POST('/clientes/{id}/invitacion', { params: { path: { id } } })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['cliente', id] }),
  })
}
