import type { ReactNode } from "react";
import { Logo } from "@/components/Logo";

// Marco de las pantallas de ingreso y registro: tarjeta blanca centrada.
export function TarjetaCuenta({ children, ancho = "max-w-md" }: { children: ReactNode; ancho?: string }) {
  return (
    <div className={`mx-auto w-full ${ancho}`}>
      <div className="overflow-hidden rounded-xl bg-white shadow-xs">
        <div className="h-1.5 bg-marca" aria-hidden="true" />
        <div className="p-6 sm:p-8">
          <div className="mb-6 flex justify-center">
            <Logo tamano={64} className="ring-1 ring-zinc-200" />
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}
