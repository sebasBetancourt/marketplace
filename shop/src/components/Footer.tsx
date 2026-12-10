import Link from "next/link";
import { Logo } from "@/components/Logo";

export function Footer() {
  return (
    <footer className="bg-tinta text-zinc-400">
      <div className="h-1 bg-marca" aria-hidden="true" />
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 text-sm sm:grid-cols-3">
        <div>
          <div className="flex items-center gap-2.5 text-white">
            <Logo tamano={36} />
            <span className="font-titulo text-lg font-semibold tracking-wider">S.T.A.R</span>
          </div>
          <p className="mt-3">Herramientas y materiales para ferreterías. Pasto, Nariño.</p>
        </div>
        <nav aria-label="Catálogo" className="flex flex-col gap-2">
          <p className="font-semibold text-white">Comprar</p>
          <Link href="/productos" className="hover:text-white">Catálogo</Link>
          <Link href="/buscar" className="hover:text-white">Buscar productos</Link>
          <Link href="/carrito" className="hover:text-white">Carrito</Link>
        </nav>
        <nav aria-label="Cuenta" className="flex flex-col gap-2">
          <p className="font-semibold text-white">Tu cuenta</p>
          <Link href="/ingresar" className="hover:text-white">Ingresar</Link>
          <Link href="/registro" className="hover:text-white">Registrar mi ferretería</Link>
          <Link href="/mis-pedidos" className="hover:text-white">Mis pedidos</Link>
        </nav>
      </div>
      <p className="border-t border-white/10 py-4 text-center font-titulo text-xs tracking-widest text-zinc-300 uppercase">
        Calidad <span className="text-marca">•</span> Resistencia <span className="text-marca">•</span> Confianza
      </p>
    </footer>
  );
}
