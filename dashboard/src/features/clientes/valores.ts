import type { DatosCliente } from '@/features/clientes/api'

export type ValoresCliente = Required<DatosCliente>
export type ErroresCliente = Partial<Record<keyof ValoresCliente, string>>

export const clienteVacio: ValoresCliente = { razon_social: '', nit: '', ciudad: '', direccion: '', telefono: '', email: '' }
