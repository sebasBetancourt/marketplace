import type { LucideIcon } from "lucide-react";
import Link from "next/link";

type Props = {
  icono: LucideIcon;
  titulo: string;
  descripcion: string;
  accion?: { href: string; texto: string };
};

// Estado vacío: qué es, por qué está vacío y qué hacer.
export function EstadoVacio({ icono: Icono, titulo, descripcion, accion }: Props) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center py-10 text-center">
      <div className="mb-5 flex size-20 items-center justify-center rounded-full bg-zinc-100" aria-hidden="true">
        <Icono className="size-9 text-tinta" strokeWidth={1.5} />
      </div>
      <h2 className="text-lg font-bold text-zinc-900">{titulo}</h2>
      <p className="mt-2 text-sm text-zinc-600">{descripcion}</p>
      {accion && (
        <Link
          href={accion.href}
          className="mt-6 rounded-lg bg-marca px-5 py-2.5 text-sm font-bold text-marca-contraste hover:bg-marca-hover"
        >
          {accion.texto}
        </Link>
      )}
    </div>
  );
}
