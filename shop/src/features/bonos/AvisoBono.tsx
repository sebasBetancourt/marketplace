import { Gift } from "lucide-react";
import { escalonPara, porcentaje, type Escalon } from "@/features/bonos/bonos";

// Aviso de promoción en la línea del carrito: "Ganas 10 % en bono" o
// "Lleva 3 más y ganas 10 % en bono". Fondo amarillo de marca, texto oscuro.
export function AvisoBono({ escalones, cantidad }: { escalones: Escalon[] | undefined; cantidad: number }) {
  const { actual, siguiente } = escalonPara(escalones, cantidad);
  if (!actual && !siguiente) return null;
  return (
    <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs">
      {actual && (
        <span className="inline-flex items-center gap-1 rounded-full bg-marca px-2 py-0.5 font-bold text-marca-contraste">
          <Gift className="size-3.5" aria-hidden="true" />
          Ganas {porcentaje(actual.porcentaje_bp)} en bono
        </span>
      )}
      {siguiente && (
        <span
          className={
            actual
              ? "text-zinc-700"
              : "inline-flex items-center gap-1 rounded-full border border-marca bg-marca/15 px-2 py-0.5 font-semibold text-zinc-900"
          }
        >
          {!actual && <Gift className="size-3.5" aria-hidden="true" />}
          Lleva {siguiente.cantidad_minima - cantidad} más y ganas {porcentaje(siguiente.porcentaje_bp)}
          {actual ? "" : " en bono"}
        </span>
      )}
    </p>
  );
}
