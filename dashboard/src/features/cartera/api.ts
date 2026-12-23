import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@/lib/api/schema'
import { api } from '@/lib/api/client'
import { ErrorApi, llamar } from '@/lib/api/errores'
import { useSucursalActual } from '@/features/sucursales/contexto'

export type ResumenCartera = components['schemas']['ResumenCartera']
export type EstadoCuentaCliente = components['schemas']['EstadoCuentaCliente']
export type EstadoCuentaSucursal = components['schemas']['EstadoCuentaSucursal']
export type CuentaEstado = EstadoCuentaSucursal['cuentas'][number]
export type Recibo = components['schemas']['Recibo']
export type NuevoRecibo = components['schemas']['NuevoRecibo']
export type PagoFinal = components['schemas']['PagoFinal']
export type CuentaBancaria = components['schemas']['CuentaBancaria']
export type DatosCuentaBancaria = components['schemas']['DatosCuentaBancaria']
export type FiltroCartera = 'vencidos' | 'saldo_favor'

// Todo lo que cambia saldos invalida la cartera, los clientes y los pedidos (su cuenta).
function useAlGuardar() {
  const queryClient = useQueryClient()
  return () => {
    for (const k of ['cartera', 'estado-cuenta', 'recibo', 'pago-final', 'pedido', 'pedidos', 'cliente']) {
      void queryClient.invalidateQueries({ queryKey: [k] })
    }
  }
}

export function useResumenCartera(f: { q?: string; filtro?: FiltroCartera }, o: { habilitado?: boolean } = {}) {
  const { parametro: sucursal } = useSucursalActual()
  return useQuery({
    queryKey: ['cartera', f, sucursal],
    queryFn: () =>
      llamar(api.GET('/cartera', { params: { query: { q: f.q || undefined, filtro: f.filtro, sucursal } } })),
    placeholderData: keepPreviousData,
    enabled: o.habilitado ?? true,
  })
}

export function useEstadoCuenta(clienteId: number) {
  const { parametro: sucursal } = useSucursalActual()
  return useQuery({
    queryKey: ['estado-cuenta', clienteId, sucursal],
    queryFn: () =>
      llamar(api.GET('/cartera/clientes/{id}', { params: { path: { id: clienteId }, query: { sucursal } } })),
  })
}

export function useRecibo(id: number) {
  return useQuery({
    queryKey: ['recibo', id],
    queryFn: () => llamar(api.GET('/cartera/recibos/{id}', { params: { path: { id } } })),
  })
}

export function usePagoFinal(cuentaId: number) {
  return useQuery({
    queryKey: ['pago-final', cuentaId],
    queryFn: () => llamar(api.GET('/cartera/cuentas/{id}/pago-final', { params: { path: { id: cuentaId } } })),
  })
}

export function useCrearRecibo() {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (body: NuevoRecibo) => llamar(api.POST('/cartera/recibos', { body })),
    onSuccess: alGuardar,
  })
}

export function useAnularRecibo(id: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (motivo: string) =>
      llamar(api.POST('/cartera/recibos/{id}/anular', { params: { path: { id } }, body: { motivo } })),
    onSuccess: alGuardar,
  })
}

export function useAnularCuenta() {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: ({ id, motivo }: { id: number; motivo: string }) =>
      llamar(api.POST('/cartera/cuentas/{id}/anular', { params: { path: { id } }, body: { motivo } })),
    onSuccess: alGuardar,
  })
}

export function useAplicarSaldoFavor() {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (body: { cuenta_id: number; monto?: number | null }) =>
      llamar(api.POST('/cartera/saldo-favor/aplicar', { body })),
    onSuccess: alGuardar,
  })
}

export function useDevolverSaldoFavor() {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (body: {
      sucursal_id: number
      cliente_id: number
      monto: number
      medio: 'efectivo' | 'transferencia'
      cuenta_bancaria_id?: number | null
      referencia?: string
      motivo: string
    }) => llamar(api.POST('/cartera/saldo-favor/devolver', { body })),
    onSuccess: alGuardar,
  })
}

export function useCuentasBancarias(habilitado = true) {
  return useQuery({
    queryKey: ['cuentas-bancarias'],
    queryFn: () => llamar(api.GET('/cuentas-bancarias')),
    enabled: habilitado,
  })
}

export function useGuardarCuentaBancaria(id?: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: DatosCuentaBancaria) =>
      id
        ? llamar(api.PUT('/cuentas-bancarias/{id}', { params: { path: { id } }, body }))
        : llamar(api.POST('/cuentas-bancarias', { body })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['cuentas-bancarias'] }),
  })
}

// Registrar en cartera un pedido confirmado antes de la cartera (D12).
export function useRegistrarEnCartera(subpedidoId: number) {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: (body: { forma_pago: 'contado' | 'credito'; plazo_dias?: number | null }) =>
      llamar(api.POST('/pedidos/{id}/cartera', { params: { path: { id: subpedidoId } }, body })),
    onSuccess: alGuardar,
  })
}

export type VistaImportacionCartera = components['schemas']['VistaImportacionCartera']

// Con filas con error al aplicar, la API devuelve la vista para mostrarlas.
export class ErrorImportacionCartera extends ErrorApi {
  readonly vista: VistaImportacionCartera | null
  constructor(status: number, codigo: string, mensaje: string, campo: string | undefined, vista: VistaImportacionCartera | null) {
    super(status, codigo, mensaje, campo)
    this.vista = vista
  }
}

export function useImportarCartera() {
  const alGuardar = useAlGuardar()
  return useMutation({
    mutationFn: async (v: { csv: File; aplicar: boolean; sucursalId?: number }) => {
      const body = new FormData()
      body.append('csv', v.csv)
      if (v.sucursalId) body.append('sucursal_id', String(v.sucursalId))
      let res: Response
      try {
        res = await fetch(`/api/cartera/importar?aplicar=${v.aplicar ? 'true' : 'false'}`, {
          method: 'POST',
          body,
          credentials: 'include',
        })
      } catch {
        throw new ErrorApi(0, 'sin_conexion', 'No hay conexión con el servidor. Revisa tu internet.')
      }
      const cuerpo = await res.json().catch(() => null)
      if (!res.ok) {
        throw new ErrorImportacionCartera(
          res.status,
          cuerpo?.error?.code ?? 'error_desconocido',
          cuerpo?.error?.message ?? 'Ocurrió un error. Intenta de nuevo.',
          cuerpo?.error?.campo,
          cuerpo?.vista ?? null,
        )
      }
      return cuerpo as VistaImportacionCartera
    },
    onSuccess: (_r, v) => {
      if (v.aplicar) alGuardar()
    },
  })
}
