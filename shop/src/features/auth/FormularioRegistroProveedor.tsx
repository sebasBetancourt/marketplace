"use client";

import { CircleCheck } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { Alerta } from "@/components/ui/Alerta";
import { Boton } from "@/components/ui/Boton";
import { Campo } from "@/components/ui/Campo";
import { api } from "@/lib/api/client";
import { esErrorApi, llamar } from "@/lib/api/errores";
import { urlLoginDashboard } from "@/lib/urls";

const PASSWORD_MINIMO = 10;

type Datos = {
  nombre: string;
  nit: string;
  ciudad: string;
  direccion: string;
  whatsapp: string;
  persona: string;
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
  if (!d.nombre.trim()) e.nombre = "Escribe el nombre de tu distribuidora";
  if (!d.ciudad.trim()) e.ciudad = "Escribe la ciudad";
  if (!d.persona.trim()) e.persona = "Escribe tu nombre";
  if (!d.celular.trim()) e.celular = "Escribe tu número de celular";
  if (d.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim())) e.email = "Revisa el email";
  if (d.password.length < PASSWORD_MINIMO) e.password = `Usa al menos ${PASSWORD_MINIMO} caracteres`;
  if (!d.acepta_datos) e.acepta_datos = "Necesitamos tu autorización para crear la cuenta";
  return e;
}

export function FormularioRegistroProveedor({ volver }: { volver?: ReactNode }) {
  const [datos, setDatos] = useState<Datos>({
    nombre: "",
    nit: "",
    ciudad: "Pasto",
    direccion: "",
    whatsapp: "",
    persona: "",
    celular: "",
    email: "",
    password: "",
    acepta_datos: false,
  });
  const [errores, setErrores] = useState<Errores>({});
  const [general, setGeneral] = useState<{ texto: string; tipo: "error" | "aviso" } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [listo, setListo] = useState(false);

  function cambiar<K extends keyof Datos>(campo: K, valor: Datos[K]) {
    setDatos((d) => ({ ...d, [campo]: valor }));
    if (errores[campo]) setErrores((e) => ({ ...e, [campo]: undefined }));
  }

  async function enviar(ev: FormEvent) {
    ev.preventDefault();
    setGeneral(null);
    const e = validar(datos);
    setErrores(e);
    if (Object.keys(e).length > 0) {
      document.querySelector<HTMLElement>(`[name="${Object.keys(e)[0]}"]`)?.focus();
      return;
    }

    setEnviando(true);
    try {
      await llamar(
        api.POST("/auth/registro-proveedor", {
          body: {
            nombre: datos.nombre,
            nit: datos.nit || undefined,
            ciudad: datos.ciudad,
            direccion: datos.direccion || undefined,
            whatsapp: datos.whatsapp || undefined,
            persona: datos.persona,
            celular: datos.celular,
            email: datos.email || undefined,
            password: datos.password,
            acepta_datos: datos.acepta_datos,
          },
        }),
      );
      setListo(true);
      window.scrollTo({ top: 0 });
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

  if (listo) {
    return (
      <div className="flex flex-col items-center text-center" role="status">
        <CircleCheck className="size-14 text-green-600" aria-hidden="true" />
        <h1 className="mt-4 text-2xl font-bold">¡{datos.nombre} quedó registrada!</h1>
        <p className="mt-2 text-sm text-zinc-600">
          Ya puedes entrar a tu panel para subir tu catálogo y recibir pedidos. Ingresa con tu celular y la contraseña
          que acabas de crear.
        </p>
        <a
          href={urlLoginDashboard}
          className="mt-6 inline-flex w-full items-center justify-center rounded-lg bg-marca px-5 py-2.5 text-sm font-bold text-marca-contraste hover:bg-marca-hover"
        >
          Ir a mi panel
        </a>
        <p className="mt-4 text-xs text-zinc-500">
          Al entrar, activa la verificación en dos pasos para proteger tu cuenta.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={enviar} className="flex flex-col gap-6" noValidate>
      <div>
        {volver}
        <h1 className="text-2xl font-bold">Vende en S.T.A.R</h1>
        <p className="mt-1 text-sm text-zinc-600">
          Publica tu catálogo para las ferreterías de la región. Tú decides si muestras tus precios o los das por
          cotización.
        </p>
      </div>

      {general && <Alerta tipo={general.tipo}>{general.texto}</Alerta>}

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-3 text-base font-bold">Tu distribuidora</legend>
        <Campo
          etiqueta="Nombre de la distribuidora"
          name="nombre"
          value={datos.nombre}
          onChange={(e) => cambiar("nombre", e.target.value)}
          autoComplete="organization"
          maxLength={200}
          ayuda="Así te verán las ferreterías en la tienda."
          error={errores.nombre}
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
            opcional
            name="direccion"
            value={datos.direccion}
            onChange={(e) => cambiar("direccion", e.target.value)}
            autoComplete="street-address"
            maxLength={300}
            error={errores.direccion}
          />
        </div>
        <Campo
          etiqueta="WhatsApp de ventas"
          opcional
          name="whatsapp"
          type="tel"
          value={datos.whatsapp}
          onChange={(e) => cambiar("whatsapp", e.target.value)}
          maxLength={30}
          ayuda="Donde te escribirán las ferreterías. Si es distinto a tu celular."
          error={errores.whatsapp}
        />
      </fieldset>

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-3 text-base font-bold">Tus datos</legend>
        <Campo
          etiqueta="Tu nombre"
          name="persona"
          value={datos.persona}
          onChange={(e) => cambiar("persona", e.target.value)}
          autoComplete="name"
          maxLength={120}
          error={errores.persona}
        />
        <Campo
          etiqueta="Celular"
          name="celular"
          type="tel"
          value={datos.celular}
          onChange={(e) => cambiar("celular", e.target.value)}
          autoComplete="tel"
          maxLength={30}
          ayuda="Con él ingresas a tu panel."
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
            Autorizo a S.T.A.R a tratar mis datos personales para crear mi cuenta y gestionar mis ventas, según la Ley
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
        Registrar mi distribuidora
      </Boton>

      <p className="border-t border-zinc-200 pt-4 text-center text-sm text-zinc-700">
        ¿Ya vendes en S.T.A.R?{" "}
        <a href={urlLoginDashboard} className="font-semibold text-marca-texto hover:underline">
          Ingresa a tu panel
        </a>
      </p>
    </form>
  );
}
