import { Pildora } from "@/components/Pildora";
import { obtenerCategorias, principales } from "@/lib/categorias";

// Fila de categorías principales en píldoras. Si no hay categorías (o la API no
// respondió), no muestra nada.
export async function PildorasCategorias({ conTodo, activa }: { conTodo?: boolean; activa?: string }) {
  const lista = principales(await obtenerCategorias());
  if (lista.length === 0) return null;
  return (
    <div className="flex gap-2 overflow-x-auto pb-1">
      {conTodo && <Pildora href="/productos" texto="Todo" activa={!activa} />}
      {lista.map((c) => (
        <Pildora key={c.id} href={`/categorias/${c.slug}`} texto={c.nombre} activa={c.slug === activa} />
      ))}
    </div>
  );
}
