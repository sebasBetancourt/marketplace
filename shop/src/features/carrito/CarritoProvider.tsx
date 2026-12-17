"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { components } from "@/lib/api/schema";
import { api } from "@/lib/api/client";
import { esErrorApi, llamar } from "@/lib/api/errores";
import type { ProductoCatalogo } from "@/lib/catalogo";
import { useSesion } from "@/lib/sesion";

export type ItemCarrito = components["schemas"]["ItemCarrito"];
// Sucursal que tiene bloqueada a la ferretería: sus productos no se envían.
export type Bloqueo = components["schemas"]["Bloqueo"];
type Linea = { id: number; cantidad: number };

// cargando: todavía no se sabe si hay sesión.
// local: visitante; el carrito vive en este navegador.
// cuenta: ferretería con sesión; el carrito vive en la API.
// no-permitido: sesión de otro rol (no compra en la tienda).
export type ModoCarrito = "cargando" | "local" | "cuenta" | "no-permitido";

// Los mismos límites que valida la API (internal/carrito).
export const CANTIDAD_MAXIMA = 100_000;
export const ITEMS_MAXIMO = 200;

// ---------------------------------------------------------------------------
// Carrito del navegador (visitantes)
// ---------------------------------------------------------------------------

// Solo se guardan ids y cantidades: el nombre y el precio se piden a la API al
// abrir el carrito, para nunca mostrar un precio viejo.
const CLAVE = "star.carrito.v1";
// Avisa a esta misma pestaña (el evento "storage" solo llega a las otras).
const EVENTO = "star:carrito";

function leerCrudo(): string {
  try {
    return localStorage.getItem(CLAVE) ?? "";
  } catch {
    // Modo privado o almacenamiento bloqueado: el carrito queda vacío.
    return "";
  }
}

function suscribir(avisar: () => void) {
  window.addEventListener("storage", avisar);
  window.addEventListener(EVENTO, avisar);
  return () => {
    window.removeEventListener("storage", avisar);
    window.removeEventListener(EVENTO, avisar);
  };
}

// Lo guardado en el navegador puede estar dañado o manipulado: se valida todo.
function parsear(crudo: string): Linea[] {
  if (!crudo) return [];
  try {
    const valor: unknown = JSON.parse(crudo);
    if (!Array.isArray(valor)) return [];
    return valor
      .filter((v): v is Linea => {
        const l = v as Partial<Linea> | null;
        return !!l && Number.isInteger(l.id) && l.id! > 0 && Number.isInteger(l.cantidad) && l.cantidad! >= 1;
      })
      .map((l) => ({ id: l.id, cantidad: Math.min(l.cantidad, CANTIDAD_MAXIMA) }))
      .slice(0, ITEMS_MAXIMO);
  } catch {
    return [];
  }
}

function escribirLocal(lineas: Linea[]) {
  try {
    if (lineas.length > 0) localStorage.setItem(CLAVE, JSON.stringify(lineas));
    else localStorage.removeItem(CLAVE);
  } catch {
    // Sin almacenamiento no hay carrito de visitante; la tienda sigue funcionando.
  }
  window.dispatchEvent(new Event(EVENTO));
}

// ---------------------------------------------------------------------------
// Contexto
// ---------------------------------------------------------------------------

type ValorCarrito = {
  modo: ModoCarrito;
  // false mientras se carga el carrito de la cuenta.
  listo: boolean;
  // Productos distintos (para el contador del encabezado).
  cantidadProductos: number;
  cantidadDe: (productoId: number) => number;
  // Ítems con su producto. null mientras falte el detalle (ver cargarDetalle).
  items: ItemCarrito[] | null;
  // Para el carrito del navegador: pide a la API los datos de los productos.
  cargarDetalle: () => void;
  // Sucursales del carrito que tienen bloqueada a la ferretería (solo con cuenta).
  bloqueos: Bloqueo[];
  // Productos que se quitaron del carrito del navegador porque ya no están a la venta.
  quitadosPorNoDisponibles: number;
  errorCarga: string | null;
  // Devuelven un mensaje de error para mostrar, o null si salió bien.
  guardar: (producto: ProductoCatalogo, cantidad: number) => Promise<string | null>;
  quitar: (productoId: number) => Promise<string | null>;
  vaciar: () => Promise<string | null>;
  // Vuelve a pedir el carrito de la cuenta (por ejemplo, después de enviar un pedido).
  recargar: () => Promise<void>;
};

const Contexto = createContext<ValorCarrito | null>(null);

const mensajeNoPermitido = "Ingresa con una cuenta de ferretería para comprar.";

function mensajeDe(e: unknown) {
  return esErrorApi(e) ? e.message : "No pudimos actualizar tu carrito. Intenta de nuevo.";
}

export function CarritoProvider({ children }: { children: ReactNode }) {
  const { usuario, estado } = useSesion();
  // Con contraseña temporal la API niega el carrito: se espera a que la cambie
  // (ExigirCambioPassword lo lleva a hacerlo) y ahí se carga y se fusiona.
  const modo: ModoCarrito =
    estado === "cargando" || usuario?.debe_cambiar_password
      ? "cargando"
      : !usuario
        ? "local"
        : usuario.rol === "cliente"
          ? "cuenta"
          : "no-permitido";
  const usuarioId = modo === "cuenta" && usuario ? usuario.id : null;

  // --- Navegador ---
  const crudo = useSyncExternalStore(suscribir, leerCrudo, () => "");
  const lineasLocales = useMemo(() => parsear(crudo), [crudo]);
  // Productos ya conocidos (de la tarjeta donde se agregaron o de /catalogo/items).
  const [conocidos, setConocidos] = useState<Map<number, ProductoCatalogo>>(() => new Map());
  const [quitadosPorNoDisponibles, setQuitados] = useState(0);
  const pidiendo = useRef(new Set<number>());

  // --- Cuenta ---
  const [cuenta, setCuenta] = useState<{
    usuarioId: number;
    items: ItemCarrito[];
    bloqueos: Bloqueo[];
    error: string | null;
  } | null>(null);
  // Solo se aplica la respuesta del último cambio: si la ferretería toca "+"
  // varias veces seguidas, una respuesta vieja no pisa a una nueva.
  const version = useRef(0);
  const cuentaActual = cuenta && cuenta.usuarioId === usuarioId ? cuenta : null;

  // Al ingresar: el carrito del navegador se suma al de la cuenta y se borra
  // del navegador. Si la fusión falla, se conserva para intentarlo otra vez.
  useEffect(() => {
    if (usuarioId === null) return;
    let vigente = true;
    const locales = parsear(leerCrudo());
    const seq = ++version.current;
    const peticion =
      locales.length > 0
        ? llamar(
            api.POST("/carrito/fusionar", {
              body: { items: locales.map((l) => ({ producto_id: l.id, cantidad: l.cantidad })) },
            }),
          )
        : llamar(api.GET("/carrito"));
    peticion
      .then((c) => {
        if (locales.length > 0) escribirLocal([]);
        if (!vigente || seq !== version.current) return;
        setCuenta({ usuarioId, items: c.items, bloqueos: c.bloqueos, error: null });
      })
      .catch((e) => {
        if (!vigente) return;
        console.warn("No se pudo cargar el carrito", e);
        setCuenta({
          usuarioId,
          items: [],
          bloqueos: [],
          error: "No pudimos cargar tu carrito. Recarga la página para intentarlo de nuevo.",
        });
      });
    return () => {
      vigente = false;
    };
  }, [usuarioId]);

  const cargarDetalle = useCallback(() => {
    if (modo !== "local") return;
    const faltan = lineasLocales.map((l) => l.id).filter((id) => !conocidos.has(id) && !pidiendo.current.has(id));
    if (faltan.length === 0) return;
    faltan.forEach((id) => pidiendo.current.add(id));
    const lotes: number[][] = [];
    for (let i = 0; i < faltan.length; i += 100) lotes.push(faltan.slice(i, i + 100));
    Promise.all(lotes.map((ids) => llamar(api.GET("/catalogo/items", { params: { query: { ids: ids.join(",") } } }))))
      .then((respuestas) => {
        const encontrados = respuestas.flat();
        setConocidos((prev) => {
          const sig = new Map(prev);
          encontrados.forEach((p) => sig.set(p.id, p));
          return sig;
        });
        // Los que la API no devolvió ya no están a la venta: se quitan.
        const visibles = new Set(encontrados.map((p) => p.id));
        const perdidos = new Set(faltan.filter((id) => !visibles.has(id)));
        if (perdidos.size > 0) {
          escribirLocal(parsear(leerCrudo()).filter((l) => !perdidos.has(l.id)));
          setQuitados((n) => n + perdidos.size);
        }
      })
      .catch((e) => console.warn("No se pudieron cargar los productos del carrito", e))
      .finally(() => faltan.forEach((id) => pidiendo.current.delete(id)));
  }, [modo, lineasLocales, conocidos]);

  // Cambio optimista en la cuenta: se ve al instante y se corrige con la
  // respuesta de la API (o se revierte si falla).
  const cambiarCuenta = useCallback(
    async (
      optimista: (items: ItemCarrito[]) => ItemCarrito[],
      peticion: () => Promise<{ items: ItemCarrito[]; bloqueos: Bloqueo[] }>,
    ): Promise<string | null> => {
      if (!cuentaActual || usuarioId === null) return "Un momento: estamos cargando tu carrito.";
      const anterior = cuentaActual.items;
      const bloqueos = cuentaActual.bloqueos;
      const seq = ++version.current;
      setCuenta({ usuarioId, items: optimista(anterior), bloqueos, error: null });
      try {
        const c = await peticion();
        if (seq === version.current) setCuenta({ usuarioId, items: c.items, bloqueos: c.bloqueos, error: null });
        return null;
      } catch (e) {
        if (seq === version.current) setCuenta({ usuarioId, items: anterior, bloqueos, error: null });
        return mensajeDe(e);
      }
    },
    [cuentaActual, usuarioId],
  );

  const quitar = useCallback(
    async (productoId: number): Promise<string | null> => {
      if (modo === "local") {
        escribirLocal(lineasLocales.filter((l) => l.id !== productoId));
        return null;
      }
      if (modo !== "cuenta") return mensajeNoPermitido;
      return cambiarCuenta(
        (items) => items.filter((i) => i.producto.id !== productoId),
        () => llamar(api.DELETE("/carrito/items/{producto_id}", { params: { path: { producto_id: productoId } } })),
      );
    },
    [modo, lineasLocales, cambiarCuenta],
  );

  const guardar = useCallback(
    async (producto: ProductoCatalogo, cantidad: number): Promise<string | null> => {
      if (!Number.isInteger(cantidad) || cantidad < 0 || cantidad > CANTIDAD_MAXIMA) {
        return `La cantidad debe estar entre 1 y ${CANTIDAD_MAXIMA.toLocaleString("es-CO")}.`;
      }
      if (cantidad === 0) return quitar(producto.id);
      const actuales = modo === "local" ? lineasLocales.map((l) => l.id) : (cuentaActual?.items ?? []).map((i) => i.producto.id);
      if (!actuales.includes(producto.id) && actuales.length >= ITEMS_MAXIMO) {
        return `Tu carrito llegó al máximo de ${ITEMS_MAXIMO} productos. Envía tu pedido o quita algunos.`;
      }
      if (modo === "local") {
        setConocidos((prev) => new Map(prev).set(producto.id, producto));
        const existe = lineasLocales.some((l) => l.id === producto.id);
        escribirLocal(
          existe
            ? lineasLocales.map((l) => (l.id === producto.id ? { ...l, cantidad } : l))
            : [...lineasLocales, { id: producto.id, cantidad }],
        );
        return null;
      }
      if (modo !== "cuenta") return modo === "cargando" ? "Un momento…" : mensajeNoPermitido;
      return cambiarCuenta(
        (items) =>
          items.some((i) => i.producto.id === producto.id)
            ? items.map((i) => (i.producto.id === producto.id ? { ...i, cantidad } : i))
            : [...items, { producto, cantidad, disponible: true }],
        () =>
          llamar(
            api.PUT("/carrito/items/{producto_id}", {
              params: { path: { producto_id: producto.id } },
              body: { cantidad },
            }),
          ),
      );
    },
    [modo, lineasLocales, cuentaActual, cambiarCuenta, quitar],
  );

  const vaciar = useCallback(async (): Promise<string | null> => {
    if (modo === "local") {
      escribirLocal([]);
      return null;
    }
    if (modo !== "cuenta") return mensajeNoPermitido;
    return cambiarCuenta(
      () => [],
      () => llamar(api.DELETE("/carrito")),
    );
  }, [modo, cambiarCuenta]);

  const recargar = useCallback(async () => {
    if (usuarioId === null) return;
    const seq = ++version.current;
    try {
      const c = await llamar(api.GET("/carrito"));
      if (seq === version.current) setCuenta({ usuarioId, items: c.items, bloqueos: c.bloqueos, error: null });
    } catch (e) {
      console.warn("No se pudo recargar el carrito", e);
    }
  }, [usuarioId]);

  const valor = useMemo<ValorCarrito>(() => {
    let lineas: Linea[] = [];
    let items: ItemCarrito[] | null = null;
    if (modo === "local") {
      lineas = lineasLocales;
      const completos = lineasLocales.every((l) => conocidos.has(l.id));
      items = completos
        ? lineasLocales.map((l) => ({ producto: conocidos.get(l.id)!, cantidad: l.cantidad, disponible: true }))
        : null;
    } else if (modo === "cuenta" && cuentaActual) {
      items = cuentaActual.items;
      lineas = items.map((i) => ({ id: i.producto.id, cantidad: i.cantidad }));
    }
    const porId = new Map(lineas.map((l) => [l.id, l.cantidad]));
    return {
      modo,
      listo: modo === "local" || (modo === "cuenta" && cuentaActual !== null),
      cantidadProductos: lineas.length,
      cantidadDe: (id) => porId.get(id) ?? 0,
      items,
      // Solo las de sucursales que siguen en el carrito (el cambio optimista aún no las actualiza).
      bloqueos: (modo === "cuenta" && cuentaActual ? cuentaActual.bloqueos : []).filter((b) =>
        (items ?? []).some((i) => i.producto.proveedor.slug === b.proveedor_slug),
      ),
      cargarDetalle,
      quitadosPorNoDisponibles,
      errorCarga: cuentaActual?.error ?? null,
      guardar,
      quitar,
      vaciar,
      recargar,
    };
  }, [modo, lineasLocales, conocidos, cuentaActual, cargarDetalle, quitadosPorNoDisponibles, guardar, quitar, vaciar, recargar]);

  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useCarrito() {
  const valor = useContext(Contexto);
  if (!valor) throw new Error("useCarrito se usó fuera de CarritoProvider");
  return valor;
}
