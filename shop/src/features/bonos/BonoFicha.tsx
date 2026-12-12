import { Gift } from "lucide-react";
import Link from "next/link";
import { porcentaje, type Escalon } from "@/features/bonos/textos";

function vence(dias: number | null) {
  if (dias === null) return "no vence";
  if (dias % 30 === 0) return dias === 30 ? "vence en 1 mes" : `vence en ${dias / 30} meses`;
  return `vence en ${dias} días`;
}

// Bloque de promoción en la ficha del producto: la escalera de bonos.
export function BonoFicha({ escalones, proveedor }: { escalones: Escalon[]; proveedor: string }) {
  if (escalones.length === 0) return null;
  return (
    <section aria-label="Bono por cantidad" className="rounded-md border-2 border-marca bg-marca/10 p-4">
      <h2 className="flex items-center gap-2 font-bold text-zinc-900">
        <span className="flex size-7 items-center justify-center rounded-full bg-marca text-marca-contraste">
          <Gift className="size-4" aria-hidden="true" />
        </span>
        Gana bono por cantidad
      </h2>
      <ul className="mt-3 flex flex-col gap-1.5 text-sm">
        {escalones.map((e) => (
          <li key={e.cantidad_minima} className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="text-zinc-800">
              Desde <strong>{e.cantidad_minima}</strong> {e.cantidad_minima === 1 ? "unidad" : "unidades"}
            </span>
            <span className="font-bold text-zinc-900">
              {porcentaje(e.porcentaje_bp)} en bono <span className="font-normal text-zinc-600">({vence(e.vence_dias)})</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-zinc-700">
        Se calcula sobre el valor sin IVA y entra a tu{" "}
        <Link href="/billetera" className="font-semibold underline">
          billetera
        </Link>{" "}
        cuando {proveedor} te entrega el pedido. Lo usas como descuento en tu próximo pedido.
      </p>
    </section>
  );
}
