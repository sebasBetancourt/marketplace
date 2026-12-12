import { Gift } from "lucide-react";
import { mejorEscalon, porcentaje, type Escalon } from "@/features/bonos/textos";

// Insignia de promoción en la tarjeta: "10 % en bono · desde 12 und.".
// Amarillo de marca con texto negro (el amarillo nunca va como texto).
export function InsigniaBono({ escalones, className = "" }: { escalones: Escalon[]; className?: string }) {
  const e = mejorEscalon(escalones);
  if (!e) return null;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-sm bg-marca px-1.5 py-0.5 text-[11px] leading-tight font-bold text-marca-contraste ${className}`}
    >
      <Gift className="size-3.5 shrink-0" aria-hidden="true" />
      {porcentaje(e.porcentaje_bp)} en bono
      {e.cantidad_minima > 1 && <span className="font-semibold"> · desde {e.cantidad_minima} und.</span>}
    </span>
  );
}
