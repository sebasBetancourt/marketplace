import { ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { CuentaHeader, EnlaceIngresar } from "@/components/CuentaHeader";
import { FranjaBeneficios } from "@/components/FranjaBeneficios";
import { Logo } from "@/components/Logo";
import { MenuCategorias } from "@/components/MenuCategorias";
import { SegunSesion } from "@/components/SegunSesion";
import { ContadorCarrito } from "@/features/carrito/ContadorCarrito";
import { obtenerCategorias, principales, subcategorias } from "@/lib/categorias";
import { urlLoginDashboard } from "@/lib/urls";

// Encabezado de la tienda (patrón de marketplace):
//  1. barra superior negra con atajos y el mensaje del momento,
//  2. barra blanca con logo, "Comprar", buscador grande, cuenta y carrito,
//  3. franja amarilla de beneficios.
export async function Header() {
  const todas = await obtenerCategorias();
  const menu = principales(todas).map((c) => ({
    id: c.id,
    nombre: c.nombre,
    slug: c.slug,
    hijas: subcategorias(todas, c.id).map((h) => ({ id: h.id, nombre: h.nombre, slug: h.slug })),
  }));

  return (
    <header className="print:hidden">
      <div className="bg-tinta text-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-2 text-sm">
          <nav className="hidden items-center gap-5 md:flex" aria-label="Atajos">
            <Link href="/productos" className="font-semibold hover:text-marca">
              Todo el catálogo
            </Link>
            <Link href="/mis-pedidos" className="hover:text-marca">
              Mis pedidos
            </Link>
            <Link href="/billetera" className="hover:text-marca">
              Mi billetera
            </Link>
          </nav>
          <p className="mx-auto truncate text-center md:mx-0">
            <SegunSesion
              sinSesion={
                <Link href="/registro?tipo=comprar" className="font-semibold hover:text-marca">
                  Todo tu surtido en un solo pedido · Crea tu cuenta
                  <ChevronRight className="inline size-4" aria-hidden="true" />
                </Link>
              }
              conSesion={
                <Link href="/productos" className="font-semibold hover:text-marca">
                  Pide a varios proveedores a la vez · Ver catálogo
                  <ChevronRight className="inline size-4" aria-hidden="true" />
                </Link>
              }
            />
          </p>
          <nav className="hidden items-center gap-2 text-zinc-300 md:flex" aria-label="Proveedores">
            <Link href="/registro?tipo=vender" className="hover:text-white">
              Vende en S.T.A.R
            </Link>
            <span aria-hidden="true">|</span>
            <a href={urlLoginDashboard} className="hover:text-white">
              Panel de proveedores
            </a>
          </nav>
        </div>
      </div>

      <div className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3 md:flex-nowrap md:gap-6">
          <Link href="/" className="flex shrink-0 items-center gap-2" aria-label="S.T.A.R, inicio">
            <Logo tamano={48} prioridad className="ring-1 ring-zinc-200" />
            <span className="hidden font-titulo text-2xl font-bold tracking-wider text-tinta sm:block">S.T.A.R</span>
          </Link>
          <MenuCategorias categorias={menu} />

          {/* Formulario GET: busca aunque el JavaScript no haya cargado. En celular baja a su propia fila. */}
          <form action="/buscar" role="search" className="order-last w-full md:order-none md:mx-6 md:flex-1">
            <label htmlFor="buscar" className="sr-only">
              Buscar productos
            </label>
            <div className="flex items-center rounded-full border-2 border-tinta bg-white focus-within:ring-4 focus-within:ring-marca/50">
              <button type="submit" aria-label="Buscar" className="pl-4 text-tinta">
                <Search className="size-5" aria-hidden="true" />
              </button>
              <input
                id="buscar"
                name="q"
                type="search"
                placeholder="Busca entre todos los productos de tus proveedores"
                className="w-full min-w-0 rounded-full bg-transparent px-3 py-2.5 text-sm text-zinc-900 outline-none placeholder:text-zinc-500"
              />
            </div>
          </form>

          <nav className="ml-auto flex shrink-0 items-center gap-5 md:ml-0" aria-label="Cuenta">
            <Suspense fallback={<EnlaceIngresar />}>
              <CuentaHeader />
            </Suspense>
            <ContadorCarrito />
          </nav>
        </div>
      </div>

      <FranjaBeneficios />
    </header>
  );
}
