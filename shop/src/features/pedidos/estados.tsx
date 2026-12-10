import type { components } from "@/lib/api/schema";

export type EstadoPedido = components["schemas"]["EstadoPedido"];

// Cómo ve la ferretería cada estado de su pedido con una distribuidora.
export const estados: Record<EstadoPedido, { texto: string; explicacion: string; clase: string }> = {
  pendiente: {
    texto: "Enviado",
    explicacion: "El proveedor todavía no lo revisa.",
    clase: "bg-sky-100 text-sky-900",
  },
  en_negociacion: {
    texto: "En negociación",
    explicacion: "El proveedor está revisando precios y detalles contigo.",
    clase: "bg-amber-100 text-amber-950",
  },
  confirmado: {
    texto: "Confirmado",
    explicacion: "El proveedor confirmó tu pedido y lo prepara para la entrega.",
    clase: "bg-green-100 text-green-900",
  },
  entregado: { texto: "Entregado", explicacion: "El proveedor marcó el pedido como entregado.", clase: "bg-zinc-200 text-zinc-900" },
  cancelado: { texto: "Cancelado", explicacion: "Cancelaste este pedido.", clase: "bg-zinc-100 text-zinc-700" },
  rechazado: { texto: "Rechazado", explicacion: "El proveedor no puede atender este pedido.", clase: "bg-red-100 text-red-900" },
  fallido: { texto: "Con error", explicacion: "Hubo un problema técnico. Escríbenos para revisarlo.", clase: "bg-red-100 text-red-900" },
};

export function InsigniaEstado({ estado }: { estado: EstadoPedido }) {
  const e = estados[estado];
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${e.clase}`}>{e.texto}</span>;
}
