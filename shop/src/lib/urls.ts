// Dirección del dashboard (panel de proveedores y administración). Es otro
// sitio: la sesión de la tienda no sirve allá y hay que ingresar de nuevo.
export const urlDashboard = (process.env.NEXT_PUBLIC_DASHBOARD_URL ?? "http://localhost:5173").replace(/\/$/, "");
export const urlLoginDashboard = `${urlDashboard}/login`;

// Ficha de un producto en la tienda. Aquí (y no en lib/catalogo.ts) para que
// los componentes de cliente la usen sin arrastrar el código de servidor.
export function urlProducto(p: { slug: string; proveedor: { slug: string } }) {
  return `/productos/${p.proveedor.slug}/${p.slug}`;
}

// Fotos de la API. En el navegador van por el rewrite /api de Next.
export function urlArchivo(url: string | null | undefined) {
  if (!url) return undefined;
  if (url.startsWith("http") || url.startsWith("/api/")) return url;
  return `/api${url}`;
}
