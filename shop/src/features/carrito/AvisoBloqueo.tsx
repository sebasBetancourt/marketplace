import { Ban, MessageCircle } from "lucide-react";
import type { ReactNode } from "react";
import type { Bloqueo } from "@/features/carrito/CarritoProvider";

// Una sucursal tiene bloqueada a la ferretería para pedidos nuevos: se muestra
// el motivo que escribió el proveedor y su WhatsApp para comunicarse.
// El motivo es texto del proveedor: se muestra como texto, nunca como HTML.
export function AvisoBloqueo({ bloqueo, children }: { bloqueo: Bloqueo; children?: ReactNode }) {
  const whatsapp = bloqueo.whatsapp?.replace(/\D/g, "");
  const mensaje = encodeURIComponent(`Hola, quiero hacerles un pedido por S.T.A.R.`);
  return (
    <div role="status" className="rounded-lg border border-red-300 bg-red-50 px-3 py-3 text-sm text-red-950">
      <p className="flex items-center gap-1.5 font-semibold">
        <Ban className="size-4 shrink-0" aria-hidden="true" /> Para pedirle a {bloqueo.proveedor}, comunícate con ellos
      </p>
      <p className="mt-1">
        <span className="text-red-900/80">Motivo:</span> {bloqueo.motivo}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        {whatsapp && (
          <a
            href={`https://wa.me/${whatsapp}?text=${mensaje}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 font-semibold text-zinc-900 hover:border-red-500"
          >
            <MessageCircle className="size-4" aria-hidden="true" /> Escribir por WhatsApp
          </a>
        )}
        {children}
      </div>
    </div>
  );
}
