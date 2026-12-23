import type { ButtonHTMLAttributes } from "react";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  // compra (amarillo): la acción principal de la pantalla en la tienda.
  variante?: "compra" | "secundario";
  cargando?: boolean;
};

const estilos = {
  compra: "bg-marca font-titulo font-bold text-marca-contraste hover:bg-marca-hover",
  secundario: "border border-zinc-400 bg-white font-semibold text-zinc-900 hover:border-zinc-600",
};

export function Boton({ variante = "compra", cargando, disabled, className = "", children, ...props }: Props) {
  return (
    <button
      {...props}
      disabled={disabled || cargando}
      aria-busy={cargando || undefined}
      className={`inline-flex items-center justify-center rounded-lg px-5 py-2.5 text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tinta disabled:cursor-not-allowed disabled:opacity-60 ${estilos[variante]} ${className}`}
    >
      {cargando ? "Un momento…" : children}
    </button>
  );
}
