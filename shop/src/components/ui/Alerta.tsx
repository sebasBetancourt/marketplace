import type { ReactNode } from "react";

const estilos = {
  error: "border-red-300 bg-red-50 text-red-900",
  aviso: "border-amber-300 bg-amber-50 text-amber-950",
};

export function Alerta({ tipo = "error", children }: { tipo?: "error" | "aviso"; children: ReactNode }) {
  return (
    <div role={tipo === "error" ? "alert" : "status"} className={`rounded-lg border px-3 py-2.5 text-sm ${estilos[tipo]}`}>
      {children}
    </div>
  );
}
