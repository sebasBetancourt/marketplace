"use client";

import { CloudOff } from "lucide-react";
import { Seccion } from "@/components/Seccion";
import { Boton } from "@/components/ui/Boton";

// Si la API no responde, el catálogo lo dice y deja reintentar.
export default function ErrorCatalogo({ retry }: { error: unknown; retry: () => void }) {
  return (
    <Seccion>
      <div className="mx-auto flex max-w-md flex-col items-center py-10 text-center">
        <div className="mb-5 flex size-20 items-center justify-center rounded-full bg-zinc-100" aria-hidden="true">
          <CloudOff className="size-9 text-tinta" strokeWidth={1.5} />
        </div>
        <h2 className="text-lg font-bold text-zinc-900">No pudimos cargar el catálogo</h2>
        <p className="mt-2 text-sm text-zinc-600">Puede ser tu conexión o un problema nuestro. Intenta de nuevo en un momento.</p>
        <Boton onClick={() => retry()} className="mt-6">
          Intentar de nuevo
        </Boton>
      </div>
    </Seccion>
  );
}
