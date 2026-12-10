import { ChevronRight } from "lucide-react";
import Link from "next/link";

type Miga = { href?: string; texto: string };

// Migas de pan: dónde está la persona dentro del catálogo.
export function Migas({ items }: { items: Miga[] }) {
  return (
    <nav aria-label="Migas de pan" className="mb-4">
      <ol className="flex flex-wrap items-center gap-1 text-sm">
        <li>
          <Link href="/" className="text-marca-texto hover:underline">
            Inicio
          </Link>
        </li>
        {items.map((m) => (
          <li key={m.texto} className="flex items-center gap-1">
            <ChevronRight className="size-3.5 text-zinc-400" aria-hidden="true" />
            {m.href ? (
              <Link href={m.href} className="text-marca-texto hover:underline">
                {m.texto}
              </Link>
            ) : (
              <span className="text-zinc-600" aria-current="page">
                {m.texto}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
