import Link from "next/link";

export function Header() {
  return (
    <header className="border-b border-zinc-200">
      <div className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-3">
        <Link href="/" className="font-semibold text-marca">
          Marketplace
        </Link>
        <nav className="flex flex-1 gap-4 text-sm text-zinc-700">
          <Link href="/productos">Catálogo</Link>
          <Link href="/buscar">Buscar</Link>
        </nav>
        <nav className="flex gap-4 text-sm text-zinc-700">
          <Link href="/carrito">Carrito</Link>
          <Link href="/ingresar">Ingresar</Link>
        </nav>
      </div>
    </header>
  );
}
