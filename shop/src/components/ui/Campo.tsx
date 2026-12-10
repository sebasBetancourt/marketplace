"use client";

import { Eye, EyeOff } from "lucide-react";
import { useId, useState, type InputHTMLAttributes } from "react";

type Props = InputHTMLAttributes<HTMLInputElement> & {
  etiqueta: string;
  ayuda?: string;
  error?: string;
  opcional?: boolean;
};

// Campo de formulario con etiqueta, ayuda y error conectados para lectores de
// pantalla. Si es de contraseña, trae el botón para mostrarla.
export function Campo({ etiqueta, ayuda, error, opcional, id, type, className = "", ...props }: Props) {
  const generado = useId();
  const idCampo = id ?? generado;
  const idDetalle = `${idCampo}-detalle`;
  const [visible, setVisible] = useState(false);
  const esPassword = type === "password";

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={idCampo} className="text-sm font-semibold text-zinc-800">
        {etiqueta}
        {opcional && <span className="ml-1 font-normal text-zinc-500">(opcional)</span>}
      </label>
      <div className="relative">
        <input
          {...props}
          id={idCampo}
          type={esPassword && visible ? "text" : type}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || ayuda ? idDetalle : undefined}
          className={`w-full rounded-lg border bg-white px-3 py-2.5 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-marca/60 ${
            esPassword ? "pr-11" : ""
          } ${error ? "border-red-600" : "border-zinc-400 focus:border-tinta"}`}
        />
        {esPassword && (
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            className="absolute inset-y-0 right-0 flex items-center px-3 text-zinc-500 hover:text-zinc-900"
            aria-label={visible ? "Ocultar contraseña" : "Mostrar contraseña"}
            aria-pressed={visible}
          >
            {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        )}
      </div>
      {(error || ayuda) && (
        <p id={idDetalle} className={`text-xs ${error ? "text-red-700" : "text-zinc-600"}`}>
          {error ?? ayuda}
        </p>
      )}
    </div>
  );
}
