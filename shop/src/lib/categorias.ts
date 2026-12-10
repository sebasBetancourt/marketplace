import { cacheLife, cacheTag } from "next/cache";
import type { components } from "@/lib/api/schema";
import { api } from "@/lib/api/client";
import { llamar } from "@/lib/api/errores";

export type Categoria = components["schemas"]["Categoria"];

// Categorías activas, desde la API (GET /categorias es pública). Son iguales
// para todos los visitantes, así que se cachean: como mucho una consulta por
// minuto a la API (perfil "minutes": revalida cada minuto). El tag permite
// invalidarlas a demanda más adelante (revalidateTag("categorias")).
export async function obtenerCategorias(): Promise<Categoria[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("categorias");
  try {
    return await llamar(api.GET("/categorias"));
  } catch (e) {
    // Si la API no responde, la tienda sigue funcionando sin la navegación por categorías.
    console.error("No se pudieron cargar las categorías", e);
    return [];
  }
}

export function principales(categorias: Categoria[]) {
  return categorias.filter((c) => c.padre_id === null).sort(porNombre);
}

export function subcategorias(categorias: Categoria[], padreId: number) {
  return categorias.filter((c) => c.padre_id === padreId).sort(porNombre);
}

function porNombre(a: Categoria, b: Categoria) {
  return a.nombre.localeCompare(b.nombre, "es");
}
