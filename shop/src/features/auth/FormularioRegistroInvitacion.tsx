"use client";

import { Store } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Alerta } from "@/components/ui/Alerta";
import { Boton } from "@/components/ui/Boton";
import { Campo } from "@/components/ui/Campo";
import { api } from "@/lib/api/client";
import { esErrorApi, llamar } from "@/lib/api/errores";
import { useSesion } from "@/lib/sesion";

const PASSWORD_MINIMO = 10;

type Datos = { nombre: string; celular: string; email: string; password: string; acepta_datos: boolean };
type Errores = Partial<Record<keyof Datos, string>>;

// Registro con el enlace de invitación de un proveedor (docs/plan-fase2-clientes.md,
// D10): la ferretería ya está registrada; aquí solo se crea la cuenta de la
// persona, ligada a esa ferretería.
export function FormularioRegistroInvitacion({ token }: { token: string }) {
  const router = useRouter();
  const { usuario, establecer } = useSesion();
  const [ferreteria, setFerreteria] = useState<{ razon_social: string; ciudad: string } | null>(null);
  const [invalida, setInvalida] = useState<string | null>(null);
  const [datos, setDatos] = useState<Datos>({ nombre: "", celular: "", email: "", password: "", acepta_datos: false });
  const [errores, setErrores] = useState<Errores>({});
  const [general, setGeneral] = useState<{ texto: string; tipo: "error" | "aviso" } | null>(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    let vigente = true;
    llamar(api.GET("/auth/invitacion/{token}", { params: { path: { token } } }))
      .then((f) => vigente && setFerreteria(f))
      .catch((e) => vigente && setInvalida(esErrorApi(e) ? e.message : "No pudimos revisar tu enlace. Intenta de nuevo."));
    return () => {
      vigente = false;
    };
  }, [token]);

  if (usuario && !enviando) {
    return (
      <Alerta tipo="aviso">
        Ya ingresaste con otra cuenta. Cierra sesión para usar este enlace de invitación.
      </Alerta>
    );
  }
  if (invalida) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-bold">Este enlace ya no sirve</h1>
        <Alerta>{invalida}</Alerta>
        <p className="text-sm text-zinc-700">
          ¿Ya creaste tu cuenta?{" "}
          <Link href="/ingresar" className="font-semibold text-marca-texto hover:underline">
            Ingresa aquí
          </Link>
        </p>
      </div>
    );
  }
  if (!ferreteria) return <p className="text-center text-sm text-zinc-500">Revisando tu enlace…</p>;

  function cambiar<K extends keyof Datos>(campo: K, valor: Datos[K]) {
    setDatos((d) => ({ ...d, [campo]: valor }));
    if (errores[campo]) setErrores((e) => ({ ...e, [campo]: undefined }));
  }

  async function enviar(ev: FormEvent) {
    ev.preventDefault();
    setGeneral(null);
    const e: Errores = {};
    if (!datos.nombre.trim()) e.nombre = "Escribe tu nombre";
    if (!datos.celular.trim()) e.celular = "Escribe tu número de celular";
    if (datos.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(datos.email.trim())) e.email = "Revisa el email";
    if (datos.password.length < PASSWORD_MINIMO) e.password = `Usa al menos ${PASSWORD_MINIMO} caracteres`;
    if (!datos.acepta_datos) e.acepta_datos = "Necesitamos tu autorización para crear la cuenta";
    setErrores(e);
    if (Object.keys(e).length > 0) {
      document.querySelector<HTMLElement>(`[name="${Object.keys(e)[0]}"]`)?.focus();
      return;
    }
    setEnviando(true);
    try {
      const res = await llamar(
        api.POST("/auth/registro-invitacion", {
          body: {
            token,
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
        // Que revise sus datos de facturación y marque su ubicación.
        router.replace("/mi-ferreteria");
      }
    } catch (err) {
      setEnviando(false);
      if (esErrorApi(err) && err.campo) {
        const campo = (err.campo === "telefono" ? "celular" : err.campo) as keyof Datos;
        setErrores({ [campo]: err.message });
      } else if (esErrorApi(err) && err.codigo === "invitacion_invalida") {
        setInvalida(err.message);
      } else if (esErrorApi(err)) {
        setGeneral({ texto: err.message, tipo: err.status === 429 ? "aviso" : "error" });
      } else {
        setGeneral({ texto: "Ocurrió un error. Intenta de nuevo.", tipo: "error" });
      }
    }
  }

  return (
    <form onSubmit={enviar} className="flex flex-col gap-6" noValidate>
      <div>
        <h1 className="text-2xl font-bold">Crea tu cuenta</h1>
        <p className="mt-3 flex items-start gap-3 rounded-lg bg-zinc-50 p-3 text-sm text-zinc-800">
          <Store className="mt-0.5 size-5 shrink-0 text-zinc-500" aria-hidden="true" />
          <span>
            Vas a crear la cuenta de <strong>{ferreteria.razon_social}</strong>
            {ferreteria.ciudad && <> ({ferreteria.ciudad})</>}. Tu proveedor ya registró los datos de la ferretería; solo
            faltan los tuyos.
          </span>
        </p>
      </div>

      {general && <Alerta tipo={general.tipo}>{general.texto}</Alerta>}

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
          autoFocus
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
            Autorizo a S.T.A.R a tratar mis datos personales y los de mi ferretería para crear la cuenta y gestionar mis
            pedidos, según la Ley 1581 de 2012.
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
    </form>
  );
}
