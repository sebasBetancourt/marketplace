"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alerta } from "@/components/ui/Alerta";
import { Boton } from "@/components/ui/Boton";
import { Campo } from "@/components/ui/Campo";
import { api } from "@/lib/api/client";
import { esErrorApi, llamar } from "@/lib/api/errores";
import { destinoSeguro } from "@/lib/destino";
import { useSesion } from "@/lib/sesion";

const MINIMO = 10;

// A qué campo pertenece cada error de la API.
const campoDeError: Record<string, string> = {
  password_actual_incorrecta: "actual",
  password_invalida: "nueva",
  codigo_requerido: "codigo",
  codigo_invalido: "codigo",
};

export function FormularioCambiarPassword() {
  const { usuario, estado, establecer } = useSesion();
  const router = useRouter();
  const params = useSearchParams();
  const desde = destinoSeguro(params.get("desde"));

  const [actual, setActual] = useState("");
  const [nueva, setNueva] = useState("");
  const [confirmacion, setConfirmacion] = useState("");
  const [codigo, setCodigo] = useState("");
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  if (estado === "cargando") return <p className="text-center text-sm text-zinc-500">Cargando…</p>;
  if (!usuario) {
    return (
      <p className="text-center text-sm text-zinc-700">
        <Link href="/ingresar?desde=%2Fcambiar-password" className="font-semibold text-marca-texto hover:underline">
          Ingresa
        </Link>{" "}
        para cambiar tu contraseña.
      </p>
    );
  }
  const u = usuario;
  const obligatorio = u.debe_cambiar_password;

  async function enviar(ev: FormEvent) {
    ev.preventDefault();
    setGeneral(null);
    const e: Record<string, string> = {};
    if (!actual) e.actual = "Escribe tu contraseña actual";
    if (nueva.length < MINIMO) e.nueva = `Debe tener al menos ${MINIMO} caracteres`;
    else if (nueva === actual) e.nueva = "Debe ser distinta a la actual";
    if (confirmacion !== nueva) e.confirmacion = "No coincide con la contraseña nueva";
    if (u.dos_pasos && !/^\d{6}$/.test(codigo)) e.codigo = "Escribe el código de 6 dígitos";
    setErrores(e);
    if (Object.keys(e).length > 0) return;

    setEnviando(true);
    try {
      await llamar(
        api.POST("/auth/password", {
          body: { password_actual: actual, password_nueva: nueva, codigo: u.dos_pasos ? codigo : undefined },
        }),
      );
      establecer({ ...u, debe_cambiar_password: false });
      router.replace(desde);
    } catch (err) {
      setEnviando(false);
      if (esErrorApi(err) && campoDeError[err.codigo]) setErrores({ [campoDeError[err.codigo]]: err.message });
      else setGeneral(err instanceof Error ? err.message : "No pudimos cambiar tu contraseña. Intenta de nuevo.");
    }
  }

  return (
    <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-bold text-zinc-900">{obligatorio ? "Crea tu contraseña" : "Cambiar contraseña"}</h1>
        <p className="mt-1 text-sm text-zinc-600">
          {obligatorio
            ? "Ingresaste con una contraseña temporal. Crea una propia para empezar a pedir."
            : "Al cambiarla se cierran tus sesiones en otros dispositivos."}
        </p>
      </div>
      {general && <Alerta>{general}</Alerta>}
      {/* Para que el gestor de contraseñas sepa de qué cuenta se trata. */}
      <input type="hidden" name="username" autoComplete="username" value={u.email ?? u.telefono ?? ""} />
      <Campo
        etiqueta={obligatorio ? "Contraseña temporal" : "Contraseña actual"}
        type="password"
        value={actual}
        onChange={(e) => setActual(e.target.value)}
        autoComplete="current-password"
        error={errores.actual}
        autoFocus
      />
      <Campo
        etiqueta="Contraseña nueva"
        type="password"
        value={nueva}
        onChange={(e) => setNueva(e.target.value)}
        autoComplete="new-password"
        ayuda={`Mínimo ${MINIMO} caracteres.`}
        error={errores.nueva}
      />
      <Campo
        etiqueta="Repite la contraseña nueva"
        type="password"
        value={confirmacion}
        onChange={(e) => setConfirmacion(e.target.value)}
        autoComplete="new-password"
        error={errores.confirmacion}
      />
      {u.dos_pasos && (
        <Campo
          etiqueta="Código de verificación"
          value={codigo}
          onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          error={errores.codigo}
        />
      )}
      <Boton type="submit" cargando={enviando} className="w-full py-3">
        Guardar contraseña
      </Boton>
    </form>
  );
}
