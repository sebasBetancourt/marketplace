"use client";

import { Banknote, LinkIcon, MapPin, MessageCircle, Phone } from "lucide-react";
import { useEffect, useState } from "react";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Logo } from "@/components/Logo";
import { Seccion } from "@/components/Seccion";
import { Alerta } from "@/components/ui/Alerta";
import { ReportarEntrega } from "@/features/despachos/ReportarEntrega";
import type { components } from "@/lib/api/schema";
import { api } from "@/lib/api/client";
import { esErrorApi, llamar } from "@/lib/api/errores";
import { formatoFechaHora } from "@/lib/fecha";
import { formatoCOP } from "@/lib/formato";

type GuiaPublica = components["schemas"]["GuiaPublica"];

const claseBoton =
  "inline-flex flex-col items-center justify-center gap-1 rounded-lg border border-zinc-400 bg-white px-2 py-3 text-sm font-semibold text-zinc-900 hover:border-zinc-600";

// La guía del enlace externo, para quien reparte sin cuenta (docs/plan-fase4-despacho.md, D5b):
// lo necesario para entregar, sin el documento del cliente ni los precios por línea.
// Se pide desde el navegador: el límite de peticiones cuenta por la IP de quien la abre.
export function GuiaPublica({ token }: { token: string }) {
  const [guia, setGuia] = useState<GuiaPublica | null>(null);
  const [error, setError] = useState<{ noSirve: boolean; mensaje: string } | null>(null);

  useEffect(() => {
    let vigente = true;
    llamar(api.GET("/guias/publica/{token}", { params: { path: { token } } }))
      .then((g) => vigente && setGuia(g))
      .catch(
        (e) =>
          vigente &&
          setError({ noSirve: esErrorApi(e, 404), mensaje: e instanceof Error ? e.message : "No pudimos cargar la guía." }),
      );
    return () => {
      vigente = false;
    };
  }, [token]);

  if (error?.noSirve) {
    return (
      <Seccion>
        <EstadoVacio
          icono={LinkIcon}
          titulo="Este enlace ya no está disponible"
          descripcion="Venció, el pedido ya se entregó o el proveedor generó otro. Pídele el enlace nuevo a quien te lo envió."
        />
      </Seccion>
    );
  }
  if (error) return <Alerta>{error.mensaje}</Alerta>;
  if (!guia) return <div aria-label="Cargando guía" className="h-64 animate-pulse rounded-xl bg-white" />;

  const telefono = guia.cliente.telefono.replace(/\D/g, "");
  const whatsappProveedor = guia.sucursal_whatsapp?.replace(/\D/g, "");

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <Seccion>
        <div className="flex items-center gap-3">
          <Logo tamano={40} className="ring-1 ring-zinc-200" />
          <div className="min-w-0">
            <p className="font-semibold">{guia.sucursal}</p>
            <p className="text-sm text-zinc-600">
              Guía {guia.numero} · Pedido #{guia.pedido_id}
            </p>
            <p className="text-xs text-zinc-600">
              Despacha {guia.despachador_nombre}, {formatoFechaHora(guia.creado_en)}
            </p>
          </div>
        </div>
      </Seccion>

      <Seccion>
        <h2 className="text-xs text-zinc-600">Entregar a</h2>
        <p className="text-lg font-bold">{guia.cliente.razon_social}</p>
        <p>{guia.entrega.direccion}</p>
        {guia.entrega.municipio && <p className="text-zinc-700">{guia.entrega.municipio}</p>}
        {!guia.entrega.con_ubicacion && (
          <p className="mt-1 text-xs text-zinc-600">Sin ubicación exacta: Maps busca la dirección.</p>
        )}
        {/* noreferrer: que el enlace con el token no viaje a otros sitios. */}
        <div className="mt-4 grid grid-cols-3 gap-2">
          <a href={guia.entrega.enlace_maps} target="_blank" rel="noopener noreferrer" className={claseBoton}>
            <MapPin className="size-5" aria-hidden="true" /> Maps
          </a>
          <a href={`tel:${guia.cliente.telefono}`} className={claseBoton}>
            <Phone className="size-5" aria-hidden="true" /> Llamar
          </a>
          <a
            href={`https://wa.me/${telefono}?text=${encodeURIComponent(
              `Hola, voy en camino con tu pedido #${guia.pedido_id} de ${guia.sucursal}.`,
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            className={claseBoton}
          >
            <MessageCircle className="size-5" aria-hidden="true" /> WhatsApp
          </a>
        </div>
      </Seccion>

      {guia.cobrar_al_entregar !== null && (
        <div className="flex items-center gap-3 rounded-xl bg-marca p-4 text-marca-contraste">
          <Banknote className="size-6 shrink-0" aria-hidden="true" />
          <p>
            Cobrar al entregar: <strong className="text-lg tabular-nums">{formatoCOP(guia.cobrar_al_entregar)}</strong>
          </p>
        </div>
      )}

      <Seccion>
        <h2 className="mb-2 font-semibold">Productos</h2>
        <ul className="divide-y divide-zinc-100 text-sm">
          {guia.productos.map((p, i) => (
            <li key={i} className="flex items-baseline justify-between gap-3 py-2">
              <span className="min-w-0">
                {p.nombre}
                <span className="block text-xs text-zinc-600">{p.sku}</span>
              </span>
              <span className="shrink-0 font-semibold tabular-nums">
                {p.cantidad} <span className="text-xs font-normal text-zinc-600">{p.unidad}</span>
              </span>
            </li>
          ))}
        </ul>
        {guia.notas && <p className="mt-3 text-sm text-zinc-800">Notas: {guia.notas}</p>}
      </Seccion>

      <ReportarEntrega token={token} reportadaEn={guia.entrega_reportada} />

      {whatsappProveedor && (
        <p className="text-center text-sm text-zinc-700">
          ¿Algún problema con la entrega?{" "}
          <a
            href={`https://wa.me/${whatsappProveedor}?text=${encodeURIComponent(`Hola, te escribo por la guía ${guia.numero}.`)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold underline"
          >
            Escríbele a {guia.sucursal}
          </a>
        </p>
      )}
    </div>
  );
}
