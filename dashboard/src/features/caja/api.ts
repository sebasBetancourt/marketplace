import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@/lib/api/schema'
import { api } from '@/lib/api/client'
import { llamar, llamarFetch } from '@/lib/api/errores'
import { sucursalPorDefecto, useSucursalActual } from '@/features/sucursales/contexto'

export type ResumenCaja = components['schemas']['ResumenCaja']
export type TurnoCaja = components['schemas']['TurnoCaja']
export type MovimientoCaja = components['schemas']['MovimientoCaja']
export type OrigenMovimiento = components['schemas']['OrigenMovimientoCaja']
export type MedioPago = components['schemas']['MedioPago']
export type PagoCaja = components['schemas']['PagoCaja']
export type Egreso = components['schemas']['Egreso']
export type NuevoEgreso = components['schemas']['NuevoEgreso']
export type CategoriaEgreso = components['schemas']['CategoriaEgreso']

// La caja es de una sucursal: la elegida o, en "Todas", la principal.
export function useSucursalCaja() {
  const ctx = useSucursalActual()
  const id = sucursalPorDefecto(ctx)
  return { id, nombre: ctx.sucursales.find((s) => s.id === id)?.nombre ?? '', varias: ctx.sucursales.length > 1 }
}

// Todo lo que mueve dinero refresca la caja, los movimientos y lo que depende de ellos.
export function useAlGuardarCaja() {
  const queryClient = useQueryClient()
  return () => {
    for (const k of ['caja', 'caja-movimientos', 'caja-turnos', 'turno', 'egresos', 'egreso', 'ventas-mostrador', 'venta-mostrador', 'pedido', 'pedidos', 'cartera', 'estado-cuenta', 'stock']) {
      void queryClient.invalidateQueries({ queryKey: [k] })
    }
  }
}

export function useResumenCaja() {
  const { id } = useSucursalCaja()
  return useQuery({
    queryKey: ['caja', id],
    queryFn: () => llamar(api.GET('/caja', { params: { query: { sucursal: id } } })),
    enabled: id !== undefined,
  })
}

export function useTurno(id: number) {
  return useQuery({
    queryKey: ['turno', id],
    queryFn: () => llamar(api.GET('/caja/turnos/{id}', { params: { path: { id } } })),
  })
}

export function useTurnos() {
  const { id } = useSucursalCaja()
  return useQuery({
    queryKey: ['caja-turnos', id],
    queryFn: () => llamar(api.GET('/caja/turnos', { params: { query: { sucursal: id } } })),
    enabled: id !== undefined,
  })
}

export function useAbrirCaja() {
  const { id } = useSucursalCaja()
  const alGuardar = useAlGuardarCaja()
  return useMutation({
    mutationFn: (base: number) => llamar(api.POST('/caja/turnos', { body: { sucursal_id: id ?? null, base } })),
    onSuccess: alGuardar,
  })
}

export function useCerrarCaja(turno: number) {
  const alGuardar = useAlGuardarCaja()
  return useMutation({
    mutationFn: (body: { contado: number; nota?: string }) =>
      llamar(api.POST('/caja/turnos/{id}/cerrar', { params: { path: { id: turno } }, body })),
    onSuccess: alGuardar,
  })
}

export type FiltroMovimientos = { medio?: MedioPago; origen?: OrigenMovimiento; desde?: string; hasta?: string; turno?: number; pagina?: number }

export function useMovimientosCaja(f: FiltroMovimientos) {
  const { id } = useSucursalCaja()
  return useQuery({
    queryKey: ['caja-movimientos', f, id],
    queryFn: () => llamar(api.GET('/caja/movimientos', { params: { query: { ...f, sucursal: id } } })),
    enabled: id !== undefined,
    placeholderData: keepPreviousData,
  })
}

export function useCategoriasEgreso() {
  return useQuery({
    queryKey: ['categorias-egreso'],
    queryFn: () => llamar(api.GET('/caja/categorias')),
  })
}

export function useGuardarCategoria(id?: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: { nombre: string; activa: boolean }) =>
      id
        ? llamar(api.PUT('/caja/categorias/{id}', { params: { path: { id } }, body }))
        : llamar(api.POST('/caja/categorias', { body: { nombre: body.nombre } })),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['categorias-egreso'] }),
  })
}

export function useEgresos(f: { categoria?: number; deducible?: 'si' | 'no'; desde?: string; hasta?: string; pagina?: number }) {
  const { id } = useSucursalCaja()
  return useQuery({
    queryKey: ['egresos', f, id],
    queryFn: () => llamar(api.GET('/caja/egresos', { params: { query: { ...f, sucursal: id } } })),
    enabled: id !== undefined,
    placeholderData: keepPreviousData,
  })
}

export function useEgreso(id: number) {
  return useQuery({
    queryKey: ['egreso', id],
    queryFn: () => llamar(api.GET('/caja/egresos/{id}', { params: { path: { id } } })),
  })
}

// Con soporte va en multipart (campo "datos" con el JSON y el archivo "soporte");
// openapi-fetch no arma multipart, así que se llama con fetch (como la importación de productos).
export function useCrearEgreso() {
  const alGuardar = useAlGuardarCaja()
  return useMutation({
    mutationFn: async ({ datos, soporte }: { datos: NuevoEgreso; soporte: File | null }): Promise<Egreso> => {
      if (!soporte) return llamar(api.POST('/caja/egresos', { body: datos }))
      const form = new FormData()
      form.append('datos', JSON.stringify(datos))
      form.append('soporte', soporte)
      return llamarFetch<Egreso>(await fetch('/api/caja/egresos', { method: 'POST', body: form, credentials: 'include' }))
    },
    onSuccess: alGuardar,
  })
}

export function useAnularEgreso(id: number) {
  const alGuardar = useAlGuardarCaja()
  return useMutation({
    mutationFn: (motivo: string) => llamar(api.POST('/caja/egresos/{id}/anular', { params: { path: { id } }, body: { motivo } })),
    onSuccess: alGuardar,
  })
}

export function useCrearIngreso() {
  const { id } = useSucursalCaja()
  const alGuardar = useAlGuardarCaja()
  return useMutation({
    mutationFn: (body: { valor: number; medio: MedioPago; cuenta_bancaria_id: number | null; concepto: string }) =>
      llamar(api.POST('/caja/ingresos', { body: { ...body, sucursal_id: id ?? null } })),
    onSuccess: alGuardar,
  })
}

export function useAnularIngreso() {
  const alGuardar = useAlGuardarCaja()
  return useMutation({
    mutationFn: ({ id, motivo }: { id: number; motivo: string }) =>
      llamar(api.POST('/caja/ingresos/{id}/anular', { params: { path: { id } }, body: { motivo } })),
    onSuccess: alGuardar,
  })
}

export function useTraslado() {
  const { id } = useSucursalCaja()
  const alGuardar = useAlGuardarCaja()
  return useMutation({
    mutationFn: (body: { cuenta_bancaria_id: number; sentido: 'consignacion' | 'retiro'; valor: number; nota?: string }) =>
      llamar(api.POST('/caja/traslados', { body: { ...body, sucursal_id: id ?? null } })),
    onSuccess: alGuardar,
  })
}

export function useSaldoInicial(cuenta: number) {
  const { id } = useSucursalCaja()
  const alGuardar = useAlGuardarCaja()
  return useMutation({
    mutationFn: (body: { fecha: string; valor: number }) =>
      llamar(api.PUT('/caja/cuentas/{id}/saldo-inicial', { params: { path: { id: cuenta } }, body: { ...body, sucursal_id: id ?? null } })),
    onSuccess: alGuardar,
  })
}
