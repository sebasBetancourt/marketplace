"use client";

import type { ReactNode } from "react";
import { useSesion } from "@/lib/sesion";

// Muestra una cosa a los visitantes y otra a quien ya tiene sesión (por
// ejemplo, "Registrar mi ferretería" solo a quien no tiene cuenta). Mientras
// se consulta la sesión se muestra la versión de visitante.
export function SegunSesion({ sinSesion, conSesion = null }: { sinSesion: ReactNode; conSesion?: ReactNode }) {
  const { usuario } = useSesion();
  return <>{usuario ? conSesion : sinSesion}</>;
}
