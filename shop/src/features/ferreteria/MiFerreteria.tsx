"use client";

import { ExternalLink, LocateFixed, MapPin } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Seccion } from "@/components/Seccion";
import { Alerta } from "@/components/ui/Alerta";
import { Boton } from "@/components/ui/Boton";
import { Campo } from "@/components/ui/Campo";
import { AvisoBloqueo } from "@/features/carrito/AvisoBloqueo";
import { BuscadorMunicipio } from "@/features/ferreteria/BuscadorMunicipio";
import {
  digitoVerificacion,
  limpiarNumero,
  nombreTipoDocumento,
  responsabilidades,
  textoFaltante,
  tiposDocumento,
  type DatosFiscales,
  type MiFerreteria as Datos,
  type Municipio,
  type Responsabilidad,
} from "@/features/ferreteria/documento";
import { api } from "@/lib/api/client";
import { esErrorApi, llamar } from "@/lib/api/errores";
import { formatoFechaHora } from "@/lib/fecha";

// "Mi ferretería": los datos con los que te facturan los proveedores, la
// ubicación de tu local para las entregas y los proveedores que no están
// recibiendo pedidos tuyos.
export function MiFerreteria() {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vigente = true;
    llamar(api.GET("/ferreteria"))
      .then((d) => vigente && setDatos(d))
      .catch((e) => vigente && setError(esErrorApi(e) ? e.message : "No pudimos cargar tus datos."));
    return () => {
      vigente = false;
    };
  }, []);

  if (error) return <Alerta>{error}</Alerta>;
  if (!datos) return <div aria-label="Cargando" className="h-64 animate-pulse rounded-xl bg-white" />;

  return (
    <div className="flex flex-col gap-4">
      {datos.bloqueos.map((b) => (
        <AvisoBloqueo key={b.proveedor_slug} bloqueo={b} />
      ))}
      <DatosFacturacion fiscal={datos.fiscal} alGuardar={setDatos} />
      <Ubicacion fiscal={datos.fiscal} alGuardar={setDatos} />
    </div>
  );
}

function Dato({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-zinc-600">{titulo}</dt>
      <dd className="break-words text-zinc-900">{children}</dd>
    </div>
  );
}

function DatosFacturacion({ fiscal: f, alGuardar }: { fiscal: DatosFiscales; alGuardar: (d: Datos) => void }) {
  const [editando, setEditando] = useState(false);
  const [guardado, setGuardado] = useState(false);

  return (
    <Seccion titulo="Datos de facturación">
      {editando ? (
        <Formulario
          fiscal={f}
          alGuardar={(d) => {
            alGuardar(d);
            setEditando(false);
            setGuardado(true);
          }}
          alCancelar={() => setEditando(false)}
        />
      ) : (
        <div className="flex flex-col gap-4 text-sm">
          {guardado && <Alerta tipo="aviso">Guardamos tus datos.</Alerta>}
          {!f.completo && (
            <Alerta tipo="aviso">
              Para que los proveedores te puedan facturar, completa: {f.faltantes.map((x) => textoFaltante[x] ?? x).join(", ")}.
            </Alerta>
          )}
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            <Dato titulo="Razón social o nombre">{f.razon_social}</Dato>
            {f.nombre_comercial && <Dato titulo="Nombre comercial">{f.nombre_comercial}</Dato>}
            <Dato titulo={f.tipo_documento ? nombreTipoDocumento(f.tipo_documento) : "Documento"}>{f.documento ?? "—"}</Dato>
            <Dato titulo="Tipo de persona">
              {f.tipo_persona === "juridica" ? "Persona jurídica" : f.tipo_persona === "natural" ? "Persona natural" : "—"}
            </Dato>
            <Dato titulo="Responsabilidades fiscales">
              {f.responsabilidades.includes("R-99-PN")
                ? "Ninguna"
                : f.responsabilidades.map((r) => responsabilidades.find((x) => x.valor === r)?.texto ?? r).join(", ")}
            </Dato>
            <Dato titulo="IVA">{f.tributo === "01" ? "Responsable de IVA" : "No responsable de IVA"}</Dato>
            <Dato titulo="Municipio">{f.municipio ? `${f.municipio.nombre}, ${f.municipio.departamento}` : "—"}</Dato>
            <Dato titulo="Dirección">{f.direccion}</Dato>
            <Dato titulo="Teléfono">{f.telefono}</Dato>
            <Dato titulo="Correo de facturación">{f.email_facturacion ?? f.email ?? "—"}</Dato>
          </dl>
          {f.actualizado_en && (
            <p className="text-xs text-zinc-600">
              Última edición: {f.actualizado_por}, {formatoFechaHora(f.actualizado_en)}
            </p>
          )}
          <div>
            <Boton variante="secundario" onClick={() => { setGuardado(false); setEditando(true); }}>
              Corregir mis datos
            </Boton>
          </div>
        </div>
      )}
    </Seccion>
  );
}

type Valores = {
  tipo_persona: "" | "juridica" | "natural";
  tipo_documento: string;
  numero_documento: string;
  razon_social: string;
  nombre_comercial: string;
  responsabilidades: Responsabilidad[];
  iva: boolean;
  municipio: Municipio | null;
  direccion: string;
  telefono: string;
  email: string;
  email_facturacion: string;
};

function Formulario({
  fiscal: f,
  alGuardar,
  alCancelar,
}: {
  fiscal: DatosFiscales;
  alGuardar: (d: Datos) => void;
  alCancelar: () => void;
}) {
  const [v, setV] = useState<Valores>({
    tipo_persona: f.tipo_persona ?? "",
    tipo_documento: f.tipo_documento ?? "",
    numero_documento: f.numero_documento ?? "",
    razon_social: f.razon_social,
    nombre_comercial: f.nombre_comercial ?? "",
    responsabilidades: f.responsabilidades.filter((r) => r !== "R-99-PN"),
    iva: f.tributo === "01",
    municipio: f.municipio,
    direccion: f.direccion,
    telefono: f.telefono,
    email: f.email ?? "",
    email_facturacion: f.email_facturacion ?? "",
  });
  const [errores, setErrores] = useState<Record<string, string | undefined>>({});
  const [guardando, setGuardando] = useState(false);

  function cambiar<K extends keyof Valores>(campo: K, valor: Valores[K]) {
    setV((x) => ({ ...x, [campo]: valor }));
    const clave = campo === "municipio" ? "municipio_codigo" : campo === "iva" ? "tributo" : campo;
    setErrores((x) => ({ ...x, [clave]: undefined, general: undefined }));
  }

  const esNIT = v.tipo_documento === "31";
  const numero = limpiarNumero(v.numero_documento);
  const dv = esNIT ? digitoVerificacion(numero) : null;

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErrores({});
    setGuardando(true);
    try {
      const d = await llamar(
        api.PUT("/ferreteria/fiscal", {
          body: {
            tipo_persona: v.tipo_persona,
            tipo_documento: v.tipo_documento,
            numero_documento: v.numero_documento,
            razon_social: v.razon_social,
            nombre_comercial: v.nombre_comercial,
            responsabilidades: v.responsabilidades,
            tributo: v.iva ? "01" : "ZZ",
            municipio_codigo: v.municipio?.codigo ?? "",
            direccion: v.direccion,
            telefono: v.telefono,
            email: v.email,
            email_facturacion: v.email_facturacion,
          },
        }),
      );
      alGuardar(d);
    } catch (err) {
      setGuardando(false);
      if (esErrorApi(err) && err.campo) {
        setErrores({ [err.campo === "dv" ? "numero_documento" : err.campo]: err.message });
      } else {
        setErrores({ general: err instanceof Error ? err.message : "No pudimos guardar tus datos. Intenta de nuevo." });
      }
    }
  }

  const claseSelect = (error?: string) =>
    `w-full rounded-lg border bg-white px-3 py-2.5 text-sm text-zinc-900 outline-none focus:ring-2 focus:ring-marca/60 ${
      error ? "border-red-600" : "border-zinc-400 focus:border-tinta"
    }`;

  return (
    <form onSubmit={enviar} noValidate className="flex flex-col gap-5">
      <p className="text-sm text-zinc-700">
        Con estos datos te facturan los proveedores. Cópialos de tu RUT. Los proveedores con los que compras también los ven.
      </p>
      {errores.general && <Alerta>{errores.general}</Alerta>}

      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1 text-sm font-semibold text-zinc-800">Tipo de persona</legend>
        <div className="flex flex-wrap gap-5 text-sm">
          {(["juridica", "natural"] as const).map((t) => (
            <label key={t} className="flex items-center gap-2">
              <input
                type="radio"
                name="tipo_persona"
                checked={v.tipo_persona === t}
                onChange={() => {
                  cambiar("tipo_persona", t);
                  if (t === "juridica" && !v.tipo_documento) cambiar("tipo_documento", "31");
                }}
                className="size-4 accent-zinc-900"
              />
              {t === "juridica" ? "Empresa (persona jurídica)" : "Persona natural"}
            </label>
          ))}
        </div>
        {errores.tipo_persona && <p className="text-xs text-red-700">{errores.tipo_persona}</p>}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-[15rem_1fr]">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="tipo_documento" className="text-sm font-semibold text-zinc-800">
            Tipo de documento
          </label>
          <select
            id="tipo_documento"
            value={v.tipo_documento}
            onChange={(e) => cambiar("tipo_documento", e.target.value)}
            aria-invalid={errores.tipo_documento ? true : undefined}
            className={claseSelect(errores.tipo_documento)}
          >
            <option value="">Elige uno</option>
            {tiposDocumento.map((t) => (
              <option key={t.valor} value={t.valor} disabled={v.tipo_persona === "juridica" && t.valor !== "31"}>
                {t.texto}
              </option>
            ))}
          </select>
          {errores.tipo_documento && <p className="text-xs text-red-700">{errores.tipo_documento}</p>}
        </div>
        <Campo
          etiqueta={esNIT ? "NIT" : "Número de documento"}
          value={v.numero_documento}
          onChange={(e) => cambiar("numero_documento", e.target.value)}
          maxLength={30}
          inputMode={esNIT || v.tipo_documento === "13" ? "numeric" : undefined}
          disabled={!v.tipo_documento}
          ayuda={
            esNIT && dv !== null && numero.length >= 6
              ? `Dígito de verificación: ${dv} (queda ${numero}-${dv})`
              : esNIT
                ? "Sin el dígito de verificación: lo calculamos."
                : undefined
          }
          error={errores.numero_documento}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Campo
          etiqueta={v.tipo_persona === "natural" ? "Nombre completo" : "Razón social"}
          value={v.razon_social}
          onChange={(e) => cambiar("razon_social", e.target.value)}
          maxLength={200}
          error={errores.razon_social}
        />
        <Campo
          etiqueta="Nombre comercial"
          opcional
          value={v.nombre_comercial}
          onChange={(e) => cambiar("nombre_comercial", e.target.value)}
          maxLength={200}
          ayuda="El nombre de tu aviso, si es distinto."
          error={errores.nombre_comercial}
        />
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold text-zinc-800">Responsabilidades fiscales</legend>
        <p className="-mt-1 text-xs text-zinc-600">Están en tu RUT. Si no tienes ninguna, déjalas sin marcar.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {responsabilidades.map((r) => (
            <label key={r.valor} className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={v.responsabilidades.includes(r.valor)}
                onChange={(e) =>
                  cambiar(
                    "responsabilidades",
                    e.target.checked ? [...v.responsabilidades, r.valor] : v.responsabilidades.filter((x) => x !== r.valor),
                  )
                }
                className="mt-0.5 size-4 accent-zinc-900"
              />
              <span>
                {r.texto} <span className="text-zinc-500">({r.valor})</span>
                <span className="block text-xs text-zinc-600">{r.ayuda}</span>
              </span>
            </label>
          ))}
        </div>
        {errores.responsabilidades && <p className="text-xs text-red-700">{errores.responsabilidades}</p>}
        <label className="mt-1 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={v.iva} onChange={(e) => cambiar("iva", e.target.checked)} className="size-4 accent-zinc-900" />
          Soy responsable de IVA
        </label>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <BuscadorMunicipio valor={v.municipio} onCambiar={(m) => cambiar("municipio", m)} error={errores.municipio_codigo} />
        <Campo
          etiqueta="Dirección"
          value={v.direccion}
          onChange={(e) => cambiar("direccion", e.target.value)}
          maxLength={300}
          autoComplete="street-address"
          error={errores.direccion}
        />
        <Campo
          etiqueta="Teléfono"
          type="tel"
          value={v.telefono}
          onChange={(e) => cambiar("telefono", e.target.value)}
          error={errores.telefono}
        />
        <Campo
          etiqueta="Email"
          opcional
          type="email"
          value={v.email}
          onChange={(e) => cambiar("email", e.target.value)}
          maxLength={254}
          error={errores.email}
        />
        <Campo
          etiqueta="Correo de facturación"
          opcional
          type="email"
          value={v.email_facturacion}
          onChange={(e) => cambiar("email_facturacion", e.target.value)}
          maxLength={254}
          ayuda="A donde te llega la factura electrónica. Si lo dejas vacío, usamos tu email."
          error={errores.email_facturacion}
        />
      </div>

      <div className="flex flex-wrap gap-3">
        <Boton type="submit" cargando={guardando}>
          Guardar mis datos
        </Boton>
        <Boton type="button" variante="secundario" onClick={alCancelar}>
          Cancelar
        </Boton>
      </div>
    </form>
  );
}

type Posicion = { latitud: number; longitud: number; precision: number };

function enlaceMaps(lat: number, lng: number) {
  return `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`;
}

// Ubicación con el GPS del celular, estando en la ferretería. Primero se
// muestra lo que encontró (con su precisión) y se guarda solo si la persona
// la confirma.
function Ubicacion({ fiscal: f, alGuardar }: { fiscal: DatosFiscales; alGuardar: (d: Datos) => void }) {
  const [buscando, setBuscando] = useState(false);
  const [encontrada, setEncontrada] = useState<Posicion | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guardada, setGuardada] = useState(false);

  function buscar() {
    setError(null);
    setGuardada(false);
    if (!("geolocation" in navigator)) {
      setError("Tu navegador no permite usar la ubicación. Prueba desde el navegador de tu celular.");
      return;
    }
    setBuscando(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setBuscando(false);
        setEncontrada({ latitud: p.coords.latitude, longitud: p.coords.longitude, precision: Math.round(p.coords.accuracy) });
      },
      (e) => {
        setBuscando(false);
        setError(
          e.code === e.PERMISSION_DENIED
            ? "No diste permiso para usar tu ubicación. Actívalo en la configuración del navegador para este sitio y vuelve a intentarlo."
            : e.code === e.TIMEOUT
              ? "Tu ubicación tardó demasiado. Sal a un lugar con mejor señal y vuelve a intentarlo."
              : "No pudimos obtener tu ubicación. Revisa que el GPS del celular esté encendido.",
        );
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  }

  async function guardar() {
    if (!encontrada) return;
    setGuardando(true);
    setError(null);
    try {
      const d = await llamar(
        api.PUT("/ferreteria/ubicacion", { body: { latitud: encontrada.latitud, longitud: encontrada.longitud } }),
      );
      alGuardar(d);
      setEncontrada(null);
      setGuardada(true);
    } catch (e) {
      setError(esErrorApi(e) ? e.message : "No pudimos guardar tu ubicación. Intenta de nuevo.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Seccion titulo="Ubicación de tu ferretería">
      <div className="flex flex-col gap-3 text-sm">
        <p className="text-zinc-700">
          Con ella los proveedores llegan directo a tu local cuando te entregan un pedido. Márcala estando en tu ferretería.
        </p>
        {guardada && <Alerta tipo="aviso">Guardamos tu ubicación.</Alerta>}
        {f.ubicacion && !encontrada && (
          <p className="flex items-center gap-2">
            <MapPin className="size-4 shrink-0 text-zinc-500" aria-hidden="true" />
            <a
              href={f.ubicacion.enlace_maps}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-marca-texto hover:underline"
            >
              Ver mi ubicación en Google Maps <ExternalLink className="size-3.5" aria-hidden="true" />
            </a>
          </p>
        )}
        {encontrada && (
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
            <p className="font-semibold text-zinc-900">Encontramos tu ubicación</p>
            <p className="text-zinc-700">Precisión: unos {encontrada.precision} metros.</p>
            {encontrada.precision > 100 && (
              <p className="mt-1 text-amber-900">
                Es poco precisa. Si puedes, sal a la puerta del local o activa el GPS y vuelve a intentarlo.
              </p>
            )}
            <a
              href={enlaceMaps(encontrada.latitud, encontrada.longitud)}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex items-center gap-1 font-semibold text-marca-texto hover:underline"
            >
              Comprobar en Google Maps <ExternalLink className="size-3.5" aria-hidden="true" />
            </a>
            <div className="mt-3 flex flex-wrap gap-3">
              <Boton onClick={guardar} cargando={guardando}>
                Guardar esta ubicación
              </Boton>
              <Boton variante="secundario" onClick={() => setEncontrada(null)}>
                Cancelar
              </Boton>
            </div>
          </div>
        )}
        {error && <Alerta>{error}</Alerta>}
        {!encontrada && (
          <div>
            <Boton variante={f.ubicacion ? "secundario" : "compra"} onClick={buscar} cargando={buscando}>
              <LocateFixed className="mr-1.5 size-4" aria-hidden="true" />
              {f.ubicacion ? "Actualizar con mi ubicación actual" : "Usar mi ubicación actual"}
            </Boton>
          </div>
        )}
      </div>
    </Seccion>
  );
}
