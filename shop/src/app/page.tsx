import Link from "next/link";

export default function InicioPage() {
  return (
    <section className="py-12">
      <h1 className="text-3xl font-semibold">Todo para tu ferretería en un solo lugar</h1>
      <p className="mt-3 max-w-xl text-zinc-600">
        Busca entre los catálogos de todos los proveedores, compara y haz un solo pedido.
      </p>
      <Link
        href="/productos"
        className="mt-6 inline-block rounded-md bg-marca px-4 py-2 text-sm text-marca-contraste"
      >
        Ver catálogo
      </Link>
    </section>
  );
}
