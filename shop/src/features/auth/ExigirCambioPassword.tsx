"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useSesion } from "@/lib/sesion";

// Quien entra con una contraseña temporal (la puso su distribuidora o S.T.A.R)
// tiene que cambiarla antes de seguir: la API le niega todo lo demás.
export function ExigirCambioPassword() {
  const { usuario } = useSesion();
  const ruta = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (usuario?.debe_cambiar_password && ruta !== "/cambiar-password") {
      router.replace(`/cambiar-password?desde=${encodeURIComponent(ruta)}`);
    }
  }, [usuario, ruta, router]);

  return null;
}
