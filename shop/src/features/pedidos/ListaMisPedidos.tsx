"use client";

import { ChevronRight, ClipboardList } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Seccion } from "@/components/Seccion";
import { Alerta } from "@/components/ui/Alerta";
import { Boton } from "@/components/ui/Boton";
import { InsigniaEstado } from "@/features/pedidos/estados";
import type { components } from "@/lib/api/schema";
import { api } from "@/lib/api/client";
import { llamar } from "@/lib/api/errores";
import { formatoFechaHora } from "@/lib/fecha";

type PedidoResumen = components["schemas"]["PedidoResumen"];

const porPagina = 20;

export function ListaMisPedidos() {
  const [pedidos, setPedidos] = useState<PedidoResumen[] | null>(null);
  const [total, setTotal] = useState(0);
  const [pagina, setPagina] = useState(1);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vigente = true;
    llamar(api.GET("/pedidos/mios", { params: { query: { pagina: 1, por_pagina: porPagina } } }))
      .then((r) => {
        if (!vigente) return;
        setPedidos(r.items);
        setTotal(r.total);
      })
      .catch((e) => vigente && setError(e instanceof Error ? e.message : "No pudimos cargar tus pedidos."));
    return () => {
      vigente = false;
    };
  }, []);

  async function verMas() {
    setCargando(true);
    try {
      const r = await llamar(api.GET("/pedidos/mios", { params: { query: { pagina: pagina + 1, por_pagina: porPagina } } }));
      setPedidos((actuales) => [...(actuales ?? []), ...r.items]);
      setTotal(r.total);
      setPagina(pagina + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos cargar más pedidos.");
    } finally {
      setCargando(false);
    }
  }

  if (error && !pedidos) return <Alerta>{error}</Alerta>;
  if (!pedidos) return <div aria-label="Cargando pedidos" className="h-48 animate-pulse rounded-xl bg-white" />;
  if (pedidos.length === 0) {
    return (
      <Seccion>
        <EstadoVacio
          icono={ClipboardList}
          titulo="Aún no has hecho pedidos"
          descripcion="Cuando envíes un pedido, aquí verás en qué estado va con cada proveedor."
          accion={{ href: "/productos", texto: "Ver catálogo" }}
        />
      </Seccion>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-3">
        {pedidos.map((p) => (
          <li key={p.id}>
            <Link href={`/mis-pedidos/${p.id}`} className="group block rounded-xl bg-white p-5 shadow-xs hover:shadow-md">
              <div className="mb-3 flex items-baseline justify-between gap-3">
                <h2 className="font-bold text-zinc-900 group-hover:underline">Pedido #{p.id}</h2>
                <span className="flex items-center gap-1 text-sm text-zinc-600">
                  {formatoFechaHora(p.creado_en)}
                  <ChevronRight className="size-4" aria-hidden="true" />
                </span>
              </div>
              <ul className="flex flex-col gap-2">
                {p.subpedidos.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="font-medium text-zinc-800">{s.proveedor.nombre}</span>
                    <span className="flex items-center gap-3">
                      <span className="text-zinc-600">
                        {s.productos === 1 ? "1 producto" : `${s.productos} productos`} · {s.unidades} u.
                      </span>
                      <InsigniaEstado estado={s.estado} />
                    </span>
                  </li>
                ))}
              </ul>
            </Link>
          </li>
        ))}
      </ul>
      {error && <Alerta>{error}</Alerta>}
      {pedidos.length < total && (
        <Boton variante="secundario" onClick={verMas} cargando={cargando} className="self-center">
          Ver pedidos anteriores
        </Boton>
      )}
    </div>
  );
}
