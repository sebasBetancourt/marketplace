import { ChevronDown, CircleUserRound, Search, ShoppingCart } from "lucide-react";
import Link from "next/link";
import { Logo } from "@/components/Logo";

// Encabezado de la tienda: franja de aviso, barra principal con buscador
// grande y fila de navegación en píldoras.
export function Header() {
  return (
    <header className="bg-tinta text-white">
      <p className="border-b border-white/10 px-4 py-1.5 text-center text-xs text-zinc-300">
        <strong className="text-white">Catálogo mayorista para ferreterías</strong> de Pasto y Nariño.{" "}
        <Link href="/registro" className="font-semibold text-marca hover:underline">
          Crea tu cuenta
        </Link>
      </p>

      <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-3 sm:gap-6">
        <Link href="/" className="flex shrink-0 items-center gap-2.5" aria-label="S.T.A.R, inicio">
          <Logo tamano={44} prioridad />
          <span className="hidden font-titulo text-xl font-semibold tracking-wider sm:block">S.T.A.R</span>
        </Link>

        {/* Formulario GET: busca aunque el JavaScript no haya cargado. */}
        <form action="/buscar" role="search" className="flex min-w-0 flex-1">
          <label htmlFor="buscar" className="sr-only">
            Buscar productos
          </label>
          <input
            id="buscar"
            name="q"
            type="search"
            placeholder="Buscar productos, marcas o referencias"
            className="w-full min-w-0 rounded-l-lg border-0 bg-white px-4 py-2.5 text-sm text-zinc-900 outline-none placeholder:text-zinc-500 focus:ring-2 focus:ring-marca"
          />
          <button
            type="submit"
            className="rounded-r-lg bg-marca px-4 text-marca-contraste hover:bg-marca-hover"
            aria-label="Buscar"
          >
            <Search className="size-5" />
          </button>
        </form>

        <nav className="flex shrink-0 items-center gap-4 sm:gap-6" aria-label="Cuenta">
          <Link href="/ingresar" className="flex items-center gap-2 hover:text-marca">
            <CircleUserRound className="size-6" aria-hidden="true" />
            <span className="hidden text-sm leading-tight lg:block">
              <span className="block text-zinc-300">Mi cuenta</span>
              <span className="font-semibold">Ingresar</span>
            </span>
          </Link>
          <Link href="/carrito" className="hover:text-marca" aria-label="Carrito">
            <ShoppingCart className="size-6" />
          </Link>
        </nav>
      </div>

      <nav className="mx-auto flex max-w-7xl gap-2 overflow-x-auto px-4 pb-3" aria-label="Catálogo">
        <Link
          href="/productos"
          className="flex shrink-0 items-center gap-1 rounded-full bg-white px-4 py-1.5 text-sm font-semibold text-tinta hover:bg-zinc-200"
        >
          Categorías <ChevronDown className="size-4" aria-hidden="true" />
        </Link>
        {[
          { href: "/productos", texto: "Todo el catálogo" },
          { href: "/mis-pedidos", texto: "Mis pedidos" },
        ].map((l) => (
          <Link
            key={l.texto}
            href={l.href}
            className="shrink-0 rounded-full border border-white/40 px-4 py-1.5 text-sm font-medium hover:border-white hover:bg-white/10"
          >
            {l.texto}
          </Link>
        ))}
      </nav>
      <div className="h-1 bg-marca" aria-hidden="true" />
    </header>
  );
}
