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
import { useSesion } from "@/lib/sesion";

const PASSWORD_MINIMO = 10;

type Datos = {
  razon_social: string;
  nit: string;
  ciudad: string;
  direccion: string;
  telefono_negocio: string;
  nombre: string;
  celular: string;
  email: string;
  password: string;
  acepta_datos: boolean;
};

type Errores = Partial<Record<keyof Datos, string>>;

// La API reporta el celular de la persona como "telefono".
const campoDeApi: Record<string, keyof Datos> = { telefono: "celular" };

function validar(d: Datos): Errores {
  const e: Errores = {};
  if (!d.razon_social.trim()) e.razon_social = "Escribe el nombre de tu ferretería";
  if (!d.ciudad.trim()) e.ciudad = "Escribe la ciudad";
  if (!d.direccion.trim()) e.direccion = "Escribe la dirección donde recibes los pedidos";
  if (!d.nombre.trim()) e.nombre = "Escribe tu nombre";
  if (!d.celular.trim()) e.celular = "Escribe tu número de celular";
  if (d.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim())) e.email = "Revisa el email";
  if (d.password.length < PASSWORD_MINIMO) e.password = `Usa al menos ${PASSWORD_MINIMO} caracteres`;
  if (!d.acepta_datos) e.acepta_datos = "Necesitamos tu autorización para crear la cuenta";
  return e;
}

export function FormularioRegistro() {
  const router = useRouter();
  const params = useSearchParams();
  const { usuario, establecer } = useSesion();
  const desde = destinoSeguro(params.get("desde"));

  const [datos, setDatos] = useState<Datos>({
    razon_social: "",
    nit: "",
    ciudad: "Pasto",
    direccion: "",
    telefono_negocio: "",
    nombre: "",
    celular: "",
    email: "",
    password: "",
    acepta_datos: false,
  });
  const [errores, setErrores] = useState<Errores>({});
  const [general, setGeneral] = useState<{ texto: string; tipo: "error" | "aviso" } | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (usuario) router.replace(desde);
  }, [usuario, desde, router]);

  function cambiar<K extends keyof Datos>(campo: K, valor: Datos[K]) {
    setDatos((d) => ({ ...d, [campo]: valor }));
    // El error de un campo se borra apenas la persona lo corrige.
    if (errores[campo]) setErrores((e) => ({ ...e, [campo]: undefined }));
  }

  async function enviar(ev: FormEvent) {
    ev.preventDefault();
    setGeneral(null);
    const e = validar(datos);
    setErrores(e);
    if (Object.keys(e).length > 0) {
      // Lleva el foco al primer campo con error.
      const primero = Object.keys(e)[0];
      document.querySelector<HTMLElement>(`[name="${primero}"]`)?.focus();
      return;
    }

    setEnviando(true);
    try {
      const res = await llamar(
        api.POST("/auth/registro", {
          body: {
            razon_social: datos.razon_social,
            nit: datos.nit || undefined,
            ciudad: datos.ciudad,
            direccion: datos.direccion,
            telefono_negocio: datos.telefono_negocio || undefined,
            nombre: datos.nombre,
            celular: datos.celular,
            email: datos.email || undefined,
            password: datos.password,
            acepta_datos: datos.acepta_datos,
          },
        }),
      );
      if (res.usuario) {
        establecer(res.usuario);
        router.replace(desde);
      }
    } catch (err) {
      if (esErrorApi(err) && err.campo) {
        const campo = campoDeApi[err.campo] ?? (err.campo as keyof Datos);
        setErrores({ [campo]: err.message });
        document.querySelector<HTMLElement>(`[name="${campo}"]`)?.focus();
      } else if (esErrorApi(err)) {
        setGeneral({ texto: err.message, tipo: err.status === 429 ? "aviso" : "error" });
      } else {
        setGeneral({ texto: "Ocurrió un error. Intenta de nuevo.", tipo: "error" });
      }
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={enviar} className="flex flex-col gap-6" noValidate>
      <div>
        <h1 className="text-2xl font-bold">Compra para tu ferretería</h1>
        <p className="mt-1 text-sm text-zinc-600">
          Gratis y en un minuto. Con tu cuenta ves los precios, armas tu carrito y haces pedidos.
        </p>
      </div>

      {general && <Alerta tipo={general.tipo}>{general.texto}</Alerta>}

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-3 text-base font-bold">Tu ferretería</legend>
        <Campo
          etiqueta="Nombre de la ferretería"
          name="razon_social"
          value={datos.razon_social}
          onChange={(e) => cambiar("razon_social", e.target.value)}
          autoComplete="organization"
          maxLength={200}
          error={errores.razon_social}
          autoFocus
        />
        <Campo
          etiqueta="NIT"
          opcional
          name="nit"
          value={datos.nit}
          onChange={(e) => cambiar("nit", e.target.value)}
          inputMode="numeric"
          maxLength={30}
          error={errores.nit}
        />
        <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
          <Campo
            etiqueta="Ciudad"
            name="ciudad"
            value={datos.ciudad}
            onChange={(e) => cambiar("ciudad", e.target.value)}
            autoComplete="address-level2"
            maxLength={100}
            error={errores.ciudad}
          />
          <Campo
            etiqueta="Dirección"
            name="direccion"
            value={datos.direccion}
            onChange={(e) => cambiar("direccion", e.target.value)}
            autoComplete="street-address"
            maxLength={300}
            ayuda="Donde recibes los pedidos."
            error={errores.direccion}
          />
        </div>
        <Campo
          etiqueta="Teléfono de la ferretería"
          opcional
          name="telefono_negocio"
          type="tel"
          value={datos.telefono_negocio}
          onChange={(e) => cambiar("telefono_negocio", e.target.value)}
          maxLength={30}
          ayuda="Si es distinto a tu celular."
          error={errores.telefono_negocio}
        />
      </fieldset>

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-3 text-base font-bold">Tus datos</legend>
        <Campo
          etiqueta="Tu nombre"
          name="nombre"
          value={datos.nombre}
          onChange={(e) => cambiar("nombre", e.target.value)}
          autoComplete="name"
          maxLength={120}
          error={errores.nombre}
        />
        <Campo
          etiqueta="Celular"
          name="celular"
          type="tel"
          value={datos.celular}
          onChange={(e) => cambiar("celular", e.target.value)}
          autoComplete="tel"
          maxLength={30}
          ayuda="Con él ingresas a tu cuenta."
          error={errores.celular}
        />
        <Campo
          etiqueta="Email"
          opcional
          name="email"
          type="email"
          value={datos.email}
          onChange={(e) => cambiar("email", e.target.value)}
          autoComplete="email"
          maxLength={254}
          ayuda="También podrás ingresar con él."
          error={errores.email}
        />
        <Campo
          etiqueta="Contraseña"
          name="password"
          type="password"
          value={datos.password}
          onChange={(e) => cambiar("password", e.target.value)}
          autoComplete="new-password"
          maxLength={128}
          ayuda={`Mínimo ${PASSWORD_MINIMO} caracteres.`}
          error={errores.password}
        />
      </fieldset>

      <div>
        <label className="flex items-start gap-3 text-sm text-zinc-700">
          <input
            type="checkbox"
            name="acepta_datos"
            checked={datos.acepta_datos}
            onChange={(e) => cambiar("acepta_datos", e.target.checked)}
            aria-invalid={errores.acepta_datos ? true : undefined}
            aria-describedby={errores.acepta_datos ? "acepta-error" : undefined}
            className="mt-0.5 size-4 shrink-0 accent-tinta"
          />
          <span>
            Autorizo a S.T.A.R a tratar mis datos personales para crear mi cuenta y gestionar mis pedidos, según la Ley
            1581 de 2012.
          </span>
        </label>
        {errores.acepta_datos && (
          <p id="acepta-error" className="mt-1.5 text-xs text-red-700">
            {errores.acepta_datos}
          </p>
        )}
      </div>

      <Boton type="submit" cargando={enviando} className="w-full">
        Crear mi cuenta
      </Boton>

      <p className="border-t border-zinc-200 pt-4 text-center text-sm text-zinc-700">
        ¿Ya tienes cuenta?{" "}
        <Link
          href={desde === "/" ? "/ingresar" : `/ingresar?desde=${encodeURIComponent(desde)}`}
          className="font-semibold text-marca-texto hover:underline"
        >
          Ingresa aquí
        </Link>
      </p>
    </form>
  );
}
