"use client";

import { ChevronDown, CircleUserRound } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useSesion } from "@/lib/sesion";

// Parte del encabezado que depende de la sesión: "Ingresar" o el menú de la cuenta.
export function CuentaHeader() {
  const { usuario, cerrarSesion } = useSesion();
  const router = useRouter();
  const ruta = usePathname();
  const [abierto, setAbierto] = useState(false);
  const contenedor = useRef<HTMLDivElement>(null);

  // El menú se cierra al hacer clic afuera o con Escape.
  useEffect(() => {
    if (!abierto) return;
    function clicAfuera(e: MouseEvent) {
      if (!contenedor.current?.contains(e.target as Node)) setAbierto(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") setAbierto(false);
    }
    document.addEventListener("mousedown", clicAfuera);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", clicAfuera);
      document.removeEventListener("keydown", escape);
    };
  }, [abierto]);

  if (!usuario) {
    // Mientras se consulta la sesión se muestra "Ingresar": es lo más común y
    // evita que el encabezado salte al cargar.
    const enCuenta = ruta?.startsWith("/ingresar") || ruta?.startsWith("/registro");
    const desde = ruta && ruta !== "/" && !enCuenta ? `?desde=${encodeURIComponent(ruta)}` : "";
    return <EnlaceIngresar href={`/ingresar${desde}`} />;
  }

  const primerNombre = usuario.nombre.split(" ")[0];
  return (
    <div ref={contenedor} className="relative">
      <button
        onClick={() => setAbierto((a) => !a)}
        aria-expanded={abierto}
        aria-haspopup="menu"
        className="flex items-center gap-1.5 text-tinta hover:text-marca-texto"
      >
        <CircleUserRound className="size-6" aria-hidden="true" />
        <span className="hidden text-left text-sm leading-tight lg:block">
          <span className="block text-xs text-zinc-600">Hola, {primerNombre}</span>
          <span className="flex items-center gap-0.5 font-semibold">
            Mi cuenta <ChevronDown className="size-3.5" aria-hidden="true" />
          </span>
        </span>
        <span className="sr-only lg:hidden">Mi cuenta</span>
      </button>

      {abierto && (
        <div
          role="menu"
          className="absolute right-0 z-20 mt-3 w-56 overflow-hidden rounded-xl bg-white py-1 text-sm text-zinc-900 shadow-lg ring-1 ring-black/5"
        >
          <p className="border-b border-zinc-100 px-4 py-2.5">
            <span className="block font-semibold">{usuario.nombre}</span>
            <span className="block truncate text-xs text-zinc-500">{usuario.telefono ?? usuario.email}</span>
          </p>
          <Link role="menuitem" href="/mis-pedidos" onClick={() => setAbierto(false)} className="block px-4 py-2 hover:bg-zinc-100">
            Mis pedidos
          </Link>
          <Link role="menuitem" href="/billetera" onClick={() => setAbierto(false)} className="block px-4 py-2 hover:bg-zinc-100">
            Mi billetera
          </Link>
          <Link role="menuitem" href="/mi-ferreteria" onClick={() => setAbierto(false)} className="block px-4 py-2 hover:bg-zinc-100">
            Mi ferretería
          </Link>
          <Link role="menuitem" href="/estado-de-cuenta" onClick={() => setAbierto(false)} className="block px-4 py-2 hover:bg-zinc-100">
            Estado de cuenta
          </Link>
          <button
            role="menuitem"
            onClick={async () => {
              setAbierto(false);
              await cerrarSesion();
              router.push("/");
            }}
            className="block w-full px-4 py-2 text-left hover:bg-zinc-100"
          >
            Cerrar sesión
          </button>
        </div>
      )}
    </div>
  );
}

// También es el respaldo del <Suspense> del encabezado (usePathname lo exige).
export function EnlaceIngresar({ href = "/ingresar" }: { href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-1.5 text-tinta hover:text-marca-texto">
      <CircleUserRound className="size-6" aria-hidden="true" />
      <span className="hidden text-sm font-semibold lg:block">Inicia sesión</span>
      <span className="sr-only lg:hidden">Ingresar</span>
    </Link>
  );
}
