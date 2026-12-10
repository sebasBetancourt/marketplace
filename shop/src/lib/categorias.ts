// PROVISIONAL: atajos de categorías para la portada mientras no exista el
// endpoint de categorías en la API. Cuando exista, se reemplaza por los datos
// reales (las categorías son globales y las administra el superadmin).
export const categoriasProvisionales = [
  { slug: "herramientas-manuales", nombre: "Herramientas manuales" },
  { slug: "herramientas-electricas", nombre: "Herramientas eléctricas" },
  { slug: "pinturas", nombre: "Pinturas" },
  { slug: "tornilleria", nombre: "Tornillería" },
  { slug: "plomeria", nombre: "Plomería" },
  { slug: "electricidad", nombre: "Electricidad" },
];

export function nombreDesdeSlug(slug: string) {
  const conocida = categoriasProvisionales.find((c) => c.slug === slug);
  if (conocida) return conocida.nombre;
  const texto = decodeURIComponent(slug).replace(/-/g, " ");
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}
