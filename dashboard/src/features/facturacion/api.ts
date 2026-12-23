import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@/lib/api/schema'
import { api } from '@/lib/api/client'
import { llamar } from '@/lib/api/errores'
import { useSucursalActual } from '@/features/sucursales/contexto'

export type ConexionFactus = components['schemas']['ConexionFactus']
export type DatosConexionFactus = components['schemas']['DatosConexionFactus']
export type RangoFactus = components['schemas']['RangoFactus']
export type ConfigFacturacionSucursal = components['schemas']['ConfigFacturacionSucursal']
export type DocumentoElectronico = components['schemas']['DocumentoElectronico']
export type FilaDocumento = components['schemas']['FilaDocumentoElectronico']
export type TipoDocumento = components['schemas']['TipoDocumentoElectronico']
export type EstadoDocumento = components['schemas']['EstadoDocumentoElectronico']
export type NuevaFactura = components['schemas']['NuevaFactura']
export type VistaPrevia = components['schemas']['VistaPreviaFactura']
export type PedidoPorFacturar = components['schemas']['PedidoPorFacturar']
export type NuevaNota = components['schemas']['NuevaNota']
export type NuevaNotaAjuste = components['schemas']['NuevaNotaAjuste']

// Emitir o corregir cambia la facturación, el pedido, la cartera, la caja y el stock.
function useAlEmitir() {
  const queryClient = useQueryClient()
  return () => {
    for (const k of ['documentos', 'documento', 'pendientes', 'pedido', 'pedidos', 'venta-mostrador', 'cartera', 'estado-cuenta', 'caja', 'stock', 'compras', 'compra']) {
      void queryClient.invalidateQueries({ queryKey: [k] })
    }
  }
}

// ---------------------------------------------------------------------------
// Integraciones (solo el dueño)
// ---------------------------------------------------------------------------

export function useConexiones() {
  return useQuery({ queryKey: ['conexiones-factus'], queryFn: () => llamar(api.GET('/integraciones/factus')) })
}

export function useGuardarConexion(id?: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: DatosConexionFactus) =>
      id
        ? llamar(api.PUT('/integraciones/factus/{id}', { params: { path: { id } }, body }))
        : llamar(api.POST('/integraciones/factus', { body })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['conexiones-factus'] })
      void queryClient.invalidateQueries({ queryKey: ['facturacion-sucursales'] })
    },
  })
}

export function useRangos(conexion: number | null) {
  return useQuery({
    queryKey: ['rangos-factus', conexion],
    queryFn: () => llamar(api.GET('/integraciones/factus/{id}/rangos', { params: { path: { id: conexion ?? 0 } } })),
    enabled: conexion !== null,
    retry: false,
  })
}

export function useFacturacionSucursales() {
  return useQuery({ queryKey: ['facturacion-sucursales'], queryFn: () => llamar(api.GET('/integraciones/factus/sucursales')) })
}

export function useConfigurarSucursal(id: number) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: {
      conexion_id: number | null
      rango_factura: { id: number; prefijo: string } | null
      rango_nota_credito: { id: number; prefijo: string } | null
      rango_nota_debito: { id: number; prefijo: string } | null
      rango_documento_soporte: { id: number; prefijo: string } | null
      rango_nota_ajuste: { id: number; prefijo: string } | null
      confirmo_produccion: boolean
    }) => llamar(api.PUT('/integraciones/factus/sucursales/{id}', { params: { path: { id } }, body })),
    onSuccess: (r) => {
      queryClient.setQueryData(['facturacion-sucursales'], r)
      void queryClient.invalidateQueries({ queryKey: ['conexiones-factus'] })
    },
  })
}

// ---------------------------------------------------------------------------
// Facturación
// ---------------------------------------------------------------------------

export function useUnidadesDian() {
  return useQuery({ queryKey: ['unidades-dian'], queryFn: () => llamar(api.GET('/facturacion/unidades')), staleTime: Infinity })
}

export function useDocumentos(f: {
  tipo?: TipoDocumento
  estado?: EstadoDocumento
  q?: string
  pagina?: number
  ambiente?: 'produccion' | 'sandbox'
  desde?: string
  hasta?: string
}) {
  const { parametro: sucursal } = useSucursalActual()
  return useQuery({
    queryKey: ['documentos', f, sucursal],
    queryFn: () => llamar(api.GET('/facturacion/documentos', { params: { query: { ...f, q: f.q || undefined, sucursal } } })),
    placeholderData: keepPreviousData,
  })
}

export function useDocumento(id: number) {
  return useQuery({
    queryKey: ['documento', id],
    queryFn: () => llamar(api.GET('/facturacion/documentos/{id}', { params: { path: { id } } })),
    // Mientras está "enviando", se vuelve a consultar: el trabajo de reintentos la puede validar.
    refetchInterval: (q) => (q.state.data?.estado === 'enviando' ? 15_000 : false),
  })
}

export function usePendientes(f: { cliente?: number; subpedido?: number }, habilitado = true) {
  const { parametro: sucursal } = useSucursalActual()
  return useQuery({
    queryKey: ['pendientes', f, sucursal],
    queryFn: () => llamar(api.GET('/facturacion/pendientes', { params: { query: { ...f, sucursal } } })),
    enabled: habilitado,
  })
}

export function useVistaPrevia() {
  return useMutation({ mutationFn: (body: NuevaFactura) => llamar(api.POST('/facturacion/vista-previa', { body })) })
}

export function useFacturar() {
  const alEmitir = useAlEmitir()
  return useMutation({ mutationFn: (body: NuevaFactura) => llamar(api.POST('/facturacion/facturas', { body })), onSuccess: alEmitir })
}

export function useReintentar(id: number) {
  const alEmitir = useAlEmitir()
  return useMutation({
    mutationFn: () => llamar(api.POST('/facturacion/documentos/{id}/reintentar', { params: { path: { id } } })),
    onSuccess: alEmitir,
  })
}

// Nota de ajuste a un documento soporte (fase 8): es de compras.
export function useNotaAjuste(soporte: number) {
  const alEmitir = useAlEmitir()
  return useMutation({
    mutationFn: (body: NuevaNotaAjuste) =>
      llamar(api.POST('/facturacion/documentos/{id}/notas-ajuste', { params: { path: { id: soporte } }, body })),
    onSuccess: alEmitir,
  })
}

export function useDescartar(id: number) {
  const alEmitir = useAlEmitir()
  return useMutation({
    mutationFn: () => llamar(api.POST('/facturacion/documentos/{id}/descartar', { params: { path: { id } } })),
    onSuccess: alEmitir,
  })
}

export function useNota(factura: number, tipo: 'credito' | 'debito') {
  const alEmitir = useAlEmitir()
  return useMutation({
    mutationFn: (body: NuevaNota) =>
      tipo === 'credito'
        ? llamar(api.POST('/facturacion/documentos/{id}/notas-credito', { params: { path: { id: factura } }, body }))
        : llamar(api.POST('/facturacion/documentos/{id}/notas-debito', { params: { path: { id: factura } }, body })),
    onSuccess: alEmitir,
  })
}
