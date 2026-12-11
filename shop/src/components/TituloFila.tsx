import Link from "next/link";

// Título de una fila de productos: "Título - Ver todo", con una línea debajo.
export function TituloFila({ titulo, verTodo }: { titulo: string; verTodo?: string }) {
  return (
    <div className="mb-4 border-b border-zinc-300 pb-2">
      <h2 className="text-lg text-zinc-800 sm:text-xl">
        {titulo}
        {verTodo && (
          <>
            {" "}
            <span className="text-zinc-400" aria-hidden="true">
              -
            </span>{" "}
            <Link href={verTodo} className="font-semibold text-marca-texto hover:underline">
              Ver todo
            </Link>
          </>
        )}
      </h2>
    </div>
  );
}
