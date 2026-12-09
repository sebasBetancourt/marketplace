import Link from "next/link";

export default function NotFound() {
  return (
    <section className="py-12">
      <h1 className="text-2xl font-semibold">No encontramos esta página</h1>
      <Link href="/productos" className="mt-4 inline-block text-sm text-marca underline">
        Volver al catálogo
      </Link>
    </section>
  );
}
