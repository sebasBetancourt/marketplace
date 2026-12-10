import type { Metadata } from "next";
import { Suspense } from "react";
import { TarjetaCuenta } from "@/components/TarjetaCuenta";
import { FormularioIngreso } from "@/features/auth/FormularioIngreso";

export const metadata: Metadata = { title: "Ingresar", robots: { index: false } };

export default function IngresarPage() {
  return (
    <TarjetaCuenta>
      {/* useSearchParams (para ?desde=) necesita un Suspense alrededor. */}
      <Suspense fallback={<p className="text-center text-sm text-zinc-500">Cargando…</p>}>
        <FormularioIngreso />
      </Suspense>
    </TarjetaCuenta>
  );
}
