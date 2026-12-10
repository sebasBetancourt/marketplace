import type { Metadata } from "next";
import { Suspense } from "react";
import { TarjetaCuenta } from "@/components/TarjetaCuenta";
import { Registro } from "@/features/auth/Registro";

export const metadata: Metadata = {
  title: "Crear cuenta",
  description: "Crea gratis tu cuenta: compra al por mayor para tu ferretería o vende tu catálogo a las ferreterías.",
};

export default function RegistroPage() {
  return (
    <TarjetaCuenta ancho="max-w-xl">
      <Suspense fallback={<p className="text-center text-sm text-zinc-500">Cargando…</p>}>
        <Registro />
      </Suspense>
    </TarjetaCuenta>
  );
}
