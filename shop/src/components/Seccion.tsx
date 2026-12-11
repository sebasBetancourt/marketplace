import Link from "next/link";
import type { ReactNode } from "react";

type Props = {
  titulo?: string;
  // Enlace "Ver más" a la derecha del título.
  verMas?: { href: string; texto?: string };
  children: ReactNode;
  className?: string;
};

// Bloque blanco con esquinas redondeadas sobre el fondo gris de la tienda.
export function Seccion({ titulo, verMas, children, className = "" }: Props) {
  return (
    <section className={`rounded-xl border border-zinc-200 bg-white p-5 sm:p-6 ${className}`}>
      {titulo && (
        <div className="mb-4 flex items-baseline justify-between gap-4">
          <h2 className="text-xl font-bold text-zinc-900">{titulo}</h2>
          {verMas && (
            <Link href={verMas.href} className="shrink-0 text-sm font-semibold text-marca-texto hover:underline">
              {verMas.texto ?? "Ver más"}
            </Link>
          )}
        </div>
      )}
      {children}
    </section>
  );
}
