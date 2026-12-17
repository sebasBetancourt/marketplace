"use client";

import { ShoppingCart, Store, type LucideIcon } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { FormularioRegistro } from "@/features/auth/FormularioRegistro";
import { FormularioRegistroInvitacion } from "@/features/auth/FormularioRegistroInvitacion";
import { FormularioRegistroProveedor } from "@/features/auth/FormularioRegistroProveedor";

type Tipo = "comprar" | "vender";

const opciones: { tipo: Tipo; icono: LucideIcon; titulo: string; texto: string }[] = [
  {
    tipo: "comprar",
    icono: ShoppingCart,
    titulo: "Quiero comprar",
    texto: "Tengo una ferretería y quiero pedir al por mayor a varios proveedores.",
  },
  {
    tipo: "vender",
    icono: Store,
    titulo: "Quiero vender",
    texto: "Soy distribuidora o fabricante y quiero publicar mi catálogo para las ferreterías.",
  },
];

// Primer paso del registro: qué tipo de cuenta. El tipo queda en la URL
// (?tipo=comprar|vender) para poder enlazar directo a cada formulario.
export function Registro() {
  const params = useSearchParams();
  const router = useRouter();
  const ruta = usePathname();
  const tipo = params.get("tipo") as Tipo | null;
  // Enlace de invitación de un proveedor: la ferretería ya existe.
  const invitacion = params.get("invitacion");

  function elegir(t: Tipo | null) {
    const p = new URLSearchParams(params);
    if (t) p.set("tipo", t);
    else p.delete("tipo");
    const qs = p.toString();
    router.replace(qs ? `${ruta}?${qs}` : ruta, { scroll: false });
  }

  if (invitacion) return <FormularioRegistroInvitacion token={invitacion} />;

  if (tipo === "comprar" || tipo === "vender") {
    const volver = (
      <button
        type="button"
        onClick={() => elegir(null)}
        className="mb-4 text-sm font-semibold text-marca-texto hover:underline"
      >
        ← Cambiar tipo de cuenta
      </button>
    );
    return tipo === "comprar" ? (
      <>
        {volver}
        <FormularioRegistro />
      </>
    ) : (
      // El de proveedor lo muestra solo mientras llena el formulario, no en la pantalla de éxito.
      <FormularioRegistroProveedor volver={volver} />
    );
  }

  return (
    <div>
      <h1 className="text-2xl font-bold">Crea tu cuenta</h1>
      <p className="mt-1 text-sm text-zinc-600">Gratis y en un minuto. ¿Qué quieres hacer en S.T.A.R?</p>
      <div className="mt-6 grid gap-3">
        {opciones.map(({ tipo: t, icono: Icono, titulo, texto }) => (
          <button
            key={t}
            type="button"
            onClick={() => elegir(t)}
            className="flex items-start gap-4 rounded-xl border-2 border-zinc-200 p-4 text-left transition hover:border-tinta focus-visible:border-tinta focus-visible:outline-none"
          >
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-marca text-marca-contraste">
              <Icono className="size-5" aria-hidden="true" />
            </span>
            <span>
              <span className="block font-bold text-zinc-900">{titulo}</span>
              <span className="mt-0.5 block text-sm text-zinc-600">{texto}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
