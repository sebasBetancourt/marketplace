import Link from "next/link";

// Filtro o atajo en forma de píldora. La activa lleva borde grueso.
export function Pildora({ href, texto, activa }: { href: string; texto: string; activa?: boolean }) {
  return (
    <Link
      href={href}
      aria-current={activa ? "page" : undefined}
      className={`shrink-0 rounded-full border bg-white px-4 py-1.5 text-sm font-semibold ${
        activa ? "border-2 border-tinta text-tinta" : "border-zinc-300 text-zinc-800 hover:border-zinc-500"
      }`}
    >
      {texto}
    </Link>
  );
}
