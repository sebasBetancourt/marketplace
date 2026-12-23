"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Alerta } from "@/components/ui/Alerta";
import { Boton } from "@/components/ui/Boton";
import { Campo } from "@/components/ui/Campo";
import { api } from "@/lib/api/client";
import { esErrorApi, llamar } from "@/lib/api/errores";
import { destinoSeguro } from "@/lib/destino";
import { urlLoginDashboard } from "@/lib/urls";
import { useSesion, type Usuario } from "@/lib/sesion";

// Mensajes propios para esta pantalla; el resto usa el de la API.
const mensajes: Record<string, string> = {
  canal_no_permitido: "Tu cuenta es de proveedor o del equipo de S.T.A.R: se usa en el panel.",
  sesion_invalida: "Pasó demasiado tiempo. Ingresa tu contraseña de nuevo.",
};

function mensajeDe(e: unknown): { texto: string; tipo: "error" | "aviso" } | null {
  if (!e) return null;
  if (esErrorApi(e)) {
    // Una cuenta de proveedor en la tienda no es un error: se le indica a dónde ir.
    const aviso = e.status === 429 || e.codigo === "canal_no_permitido";
    return { texto: mensajes[e.codigo] ?? e.message, tipo: aviso ? "aviso" : "error" };
  }
  return { texto: "Ocurrió un error. Intenta de nuevo.", tipo: "error" };
}

export function FormularioIngreso() {
  const router = useRouter();
  const params = useSearchParams();
  const { usuario, establecer } = useSesion();
  const desde = destinoSeguro(params.get("desde"));

  const [paso, setPaso] = useState<"credenciales" | "codigo">("credenciales");
  const [identificador, setIdentificador] = useState("");
  const [password, setPassword] = useState("");
  const [codigo, setCodigo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<unknown>(null);

  // Si ya hay sesión, no tiene sentido quedarse aquí.
  useEffect(() => {
    if (usuario) router.replace(desde);
  }, [usuario, desde, router]);

  function entrar(u: Usuario) {
    establecer(u);
    router.replace(desde);
  }

  async function enviarCredenciales(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setError(null);
    try {
      const res = await llamar(
        api.POST("/auth/login", { body: { identificador, password, canal: "tienda" } }),
      );
      if (res.requiere_2fa) {
        setPassword("");
        setPaso("codigo");
      } else if (res.usuario) {
        entrar(res.usuario);
      }
    } catch (err) {
      setError(err);
    } finally {
      setEnviando(false);
    }
  }

  async function enviarCodigo(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setError(null);
    try {
      const res = await llamar(api.POST("/auth/2fa", { body: { codigo } }));
      if (res.usuario) entrar(res.usuario);
    } catch (err) {
      setError(err);
      setCodigo("");
      // La pre-sesión dura 5 minutos: si venció, se vuelve a empezar.
      if (esErrorApi(err) && err.codigo === "sesion_invalida") setPaso("credenciales");
    } finally {
      setEnviando(false);
    }
  }

  const alerta = mensajeDe(error);

  if (paso === "codigo") {
    return (
      <form onSubmit={enviarCodigo} className="flex flex-col gap-4" noValidate>
        <div>
          <h1 className="text-2xl font-bold">Verificación en dos pasos</h1>
          <p className="mt-1 text-sm text-zinc-600">Escribe el código de 6 dígitos de tu app de autenticación.</p>
        </div>
        {alerta && <Alerta tipo={alerta.tipo}>{alerta.texto}</Alerta>}
        <Campo
          etiqueta="Código"
          value={codigo}
          onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          autoFocus
        />
        <Boton type="submit" cargando={enviando} disabled={codigo.length !== 6} className="w-full">
          Verificar
        </Boton>
        <button
          type="button"
          onClick={() => {
            setPaso("credenciales");
            setError(null);
          }}
          className="text-sm font-semibold text-marca-texto hover:underline"
        >
          Volver
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={enviarCredenciales} className="flex flex-col gap-4" noValidate>
      <div>
        <h1 className="text-2xl font-bold">Ingresa a tu cuenta</h1>
        <p className="mt-1 text-sm text-zinc-600">Para ver precios, armar tu carrito y hacer pedidos.</p>
      </div>
      {alerta && (
        <Alerta tipo={alerta.tipo}>
          {alerta.texto}
          {esErrorApi(error) && error.codigo === "canal_no_permitido" && (
            <a
              href={urlLoginDashboard}
              className="mt-2 flex w-full items-center justify-center rounded-lg bg-tinta px-4 py-2 text-sm font-semibold text-white hover:bg-tinta-hover"
            >
              Ir a mi panel
            </a>
          )}
        </Alerta>
      )}
      <Campo
        etiqueta="Email o celular"
        name="identificador"
        value={identificador}
        onChange={(e) => setIdentificador(e.target.value)}
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        autoFocus
        required
      />
      <Campo
        etiqueta="Contraseña"
        name="password"
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        autoComplete="current-password"
        required
      />
      <Boton type="submit" cargando={enviando} disabled={!identificador.trim() || !password} className="w-full">
        Ingresar
      </Boton>
      <p className="text-center text-xs text-zinc-600">
        ¿Olvidaste tu contraseña? Comunícate con S.T.A.R para restablecerla.
      </p>
      <div className="border-t border-zinc-200 pt-4 text-center">
        <p className="text-sm text-zinc-700">¿Es tu primera vez en S.T.A.R?</p>
        <Link
          href={desde === "/" ? "/registro" : `/registro?desde=${encodeURIComponent(desde)}`}
          className="mt-2 inline-flex w-full items-center justify-center rounded-lg border border-zinc-400 bg-white px-5 py-2.5 text-sm font-semibold text-zinc-900 hover:border-zinc-600"
        >
          Crear una cuenta
        </Link>
      </div>
    </form>
  );
}
