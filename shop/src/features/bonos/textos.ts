import type { components } from "@/lib/api/schema";

// Funciones puras de bonos: se pueden usar en componentes de servidor y de cliente.

export type Escalon = components["schemas"]["EscalonBono"];

// 1500 → "15 %", 1250 → "12,5 %".
export function porcentaje(bp: number) {
  return `${(bp / 100).toLocaleString("es-CO", { maximumFractionDigits: 2 })} %`;
}

// Con los escalones de un producto ("desde N und., X %"), cuál gana con la
// cantidad actual y cuál sería el siguiente. La API ya resolvió la precedencia.
export function escalonPara(escalones: Escalon[] | undefined, cantidad: number) {
  let actual: Escalon | null = null;
  let siguiente: Escalon | null = null;
  for (const e of escalones ?? []) {
    if (e.cantidad_minima <= cantidad) actual = e;
    else if (!siguiente) siguiente = e;
  }
  return { actual, siguiente };
}

// El escalón que se anuncia en la tarjeta: el de mayor porcentaje.
export function mejorEscalon(escalones: Escalon[] | undefined): Escalon | null {
  let mejor: Escalon | null = null;
  for (const e of escalones ?? []) if (!mejor || e.porcentaje_bp > mejor.porcentaje_bp) mejor = e;
  return mejor;
}
