"use client";

import { useEffect, useId, useState } from "react";
import type { Municipio } from "@/features/ferreteria/documento";
import { api } from "@/lib/api/client";
import { llamar } from "@/lib/api/errores";

// Buscador de municipios (DIVIPOLA): se escribe el nombre y se elige de la lista.
export function BuscadorMunicipio({
  valor,
  onCambiar,
  error,
}: {
  valor: Municipio | null;
  onCambiar: (m: Municipio | null) => void;
  error?: string;
}) {
  const id = useId();
  const [texto, setTexto] = useState(valor ? etiqueta(valor) : "");
  const [escribiendo, setEscribiendo] = useState(false);
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(0);
  const [opciones, setOpciones] = useState<Municipio[]>([]);
  const [buscado, setBuscado] = useState<string | null>(null);

  // Solo se busca lo que la persona escribe, cuando deja de escribir.
  useEffect(() => {
    const q = texto.trim();
    if (!escribiendo || q.length < 2) return;
    let vigente = true;
    const t = setTimeout(() => {
      llamar(api.GET("/municipios", { params: { query: { q } } }))
        .then((r) => {
          if (!vigente) return;
          setOpciones(r.items);
          setBuscado(q);
          setActivo(0);
        })
        .catch(() => vigente && setOpciones([]));
    }, 250);
    return () => {
      vigente = false;
      clearTimeout(t);
    };
  }, [texto, escribiendo]);

  function elegir(m: Municipio) {
    onCambiar(m);
    setTexto(etiqueta(m));
    setEscribiendo(false);
    setAbierto(false);
    setOpciones([]);
    setBuscado(null);
  }

  const mostrarLista = abierto && escribiendo && opciones.length > 0;
  const sinResultados = abierto && escribiendo && buscado === texto.trim() && opciones.length === 0;

  return (
    <div className="relative flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold text-zinc-800">
        Municipio
      </label>
      <input
        id={id}
        role="combobox"
        aria-expanded={mostrarLista}
        aria-controls={`${id}-lista`}
        aria-activedescendant={mostrarLista && opciones[activo] ? `${id}-${opciones[activo].codigo}` : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-detalle`}
        autoComplete="off"
        value={texto}
        placeholder="Escribe tu municipio"
        onChange={(e) => {
          setTexto(e.target.value);
          setEscribiendo(true);
          setAbierto(true);
          if (valor) onCambiar(null);
        }}
        onFocus={() => setAbierto(true)}
        onBlur={() => setTimeout(() => setAbierto(false), 150)}
        onKeyDown={(e) => {
          if (!mostrarLista) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActivo((a) => Math.min(a + 1, opciones.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActivo((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            elegir(opciones[activo]);
          } else if (e.key === "Escape") {
            setAbierto(false);
          }
        }}
        className={`w-full rounded-lg border bg-white px-3 py-2.5 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-marca/60 ${
          error ? "border-red-600" : "border-zinc-400 focus:border-tinta"
        }`}
      />
      {mostrarLista && (
        <ul
          id={`${id}-lista`}
          role="listbox"
          className="absolute top-[4.6rem] z-10 max-h-64 w-full overflow-y-auto rounded-lg border border-zinc-200 bg-white py-1 text-sm shadow-lg"
        >
          {opciones.map((m, i) => (
            <li
              key={m.codigo}
              id={`${id}-${m.codigo}`}
              role="option"
              aria-selected={i === activo}
              onMouseDown={(e) => {
                e.preventDefault();
                elegir(m);
              }}
              onMouseEnter={() => setActivo(i)}
              className={`cursor-pointer px-3 py-2 ${i === activo ? "bg-zinc-100" : ""}`}
            >
              {m.nombre} <span className="text-zinc-500">· {m.departamento}</span>
            </li>
          ))}
        </ul>
      )}
      <p id={`${id}-detalle`} className={`text-xs ${error ? "text-red-700" : "text-zinc-600"}`}>
        {error ??
          (sinResultados
            ? `No encontramos “${buscado}”. Revisa cómo está escrito.`
            : valor
              ? `${valor.nombre}, ${valor.departamento}`
              : "Elige tu municipio de la lista.")}
      </p>
    </div>
  );
}

function etiqueta(m: Municipio) {
  return `${m.nombre}, ${m.departamento}`;
}
