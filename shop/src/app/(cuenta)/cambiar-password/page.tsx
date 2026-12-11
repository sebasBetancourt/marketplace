import type { Metadata } from "next";
import { Suspense } from "react";
import { TarjetaCuenta } from "@/components/TarjetaCuenta";
import { FormularioCambiarPassword } from "@/features/auth/FormularioCambiarPassword";

export const metadata: Metadata = { title: "Cambiar contraseña", robots: { index: false } };

export default function CambiarPasswordPage() {
  return (
    <TarjetaCuenta>
      {/* useSearchParams (para ?desde=) necesita un Suspense alrededor. */}
      <Suspense fallback={<p className="text-center text-sm text-zinc-500">Cargando…</p>}>
        <FormularioCambiarPassword />
      </Suspense>
    </TarjetaCuenta>
  );
}
