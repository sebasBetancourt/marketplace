import { cacheLife, cacheTag } from "next/cache";
import type { components } from "@/lib/api/schema";
import { api } from "@/lib/api/client";
import { esErrorApi, llamar } from "@/lib/api/errores";

export type ProductoCatalogo = components["schemas"]["ProductoCatalogo"];
export type FichaCatalogo = components["schemas"]["FichaCatalogo"];
export type PrecioCatalogo = components["schemas"]["PrecioCatalogo"];
export type ProveedorCatalogo = components["schemas"]["ProveedorCatalogo"];
export type PaginaCatalogo = components["schemas"]["PaginaCatalogo"];

export type FiltroCatalogo = {
  q?: string;
  categoria?: string;
  proveedor?: string;
  orden?: "relevancia" | "recientes" | "nombre";
  pagina?: number;
  porPagina?: number;
};

export const porPaginaCatalogo = 24;

// Todo lo de este archivo es la vista ANÓNIMA del catálogo: igual para todos
// los visitantes, así que se cachea en el servidor de Next (como mucho una
// consulta por minuto y por combinación de filtros). Los precios "solo para
// registrados" nunca pasan por aquí: los pide el navegador (ver PreciosSesion).
//
// Si la API falla, se lanza el error y lo muestra app/(catalogo)/error.tsx.
// Los errores no se guardan en la caché.

export async function listarCatalogo(f: FiltroCatalogo): Promise<PaginaCatalogo> {
  "use cache";
  cacheLife("minutes");
  cacheTag("catalogo");
  return llamar(
    api.GET("/catalogo/productos", {
      params: {
        query: {
          q: f.q || undefined,
          categoria: f.categoria,
          proveedor: f.proveedor,
          orden: f.orden,
          pagina: f.pagina,
          por_pagina: f.porPagina ?? porPaginaCatalogo,
        },
      },
    }),
  );
}

// Productos con bono vigente, para la fila de la portada.
export async function productosConBono(limite = 12): Promise<ProductoCatalogo[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("catalogo");
  return llamar(api.GET("/catalogo/con-bono", { params: { query: { limite } } }));
}

// null si el producto no existe o no está visible.
export async function obtenerProducto(proveedor: string, producto: string): Promise<FichaCatalogo | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag("catalogo");
  try {
    return await llamar(api.GET("/catalogo/productos/{proveedor}/{producto}", { params: { path: { proveedor, producto } } }));
  } catch (e) {
    if (esErrorApi(e, 404)) return null;
    throw e;
  }
}

// null si la distribuidora no existe o está suspendida.
export async function obtenerProveedor(slug: string): Promise<ProveedorCatalogo | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag("catalogo");
  try {
    return await llamar(api.GET("/catalogo/proveedores/{slug}", { params: { path: { slug } } }));
  } catch (e) {
    if (esErrorApi(e, 404)) return null;
    throw e;
  }
}

// Número de página desde la URL (?pagina=3). Cualquier valor raro es la 1.
export function paginaDesde(v: string | string[] | undefined) {
  const n = Number(typeof v === "string" ? v : "");
  return Number.isInteger(n) && n >= 1 && n <= 1000 ? n : 1;
}

// Ids de los productos cuyo precio depende de la sesión (los pide PreciosSesion).
export function idsConSesion(productos: Pick<ProductoCatalogo, "id" | "precio">[]) {
  return productos.filter((p) => p.precio.estado === "requiere_sesion").map((p) => p.id);
}
