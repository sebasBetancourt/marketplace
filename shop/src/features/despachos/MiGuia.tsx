"use client";

import { Printer, Truck } from "lucide-react";
import { useEffect, useState } from "react";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Logo } from "@/components/Logo";
import { Seccion } from "@/components/Seccion";
import { Alerta } from "@/components/ui/Alerta";
import { Boton } from "@/components/ui/Boton";
import type { components } from "@/lib/api/schema";
import { api } from "@/lib/api/client";
import { esErrorApi, llamar } from "@/lib/api/errores";
import { formatoFechaHora } from "@/lib/fecha";
import { formatoCOP } from "@/lib/formato";

type Guia = components["schemas"]["Guia"];

// La guía de despacho de un pedido de la ferretería (docs/plan-fase4-despacho.md, D9):
// la ve con sus precios y la "descarga" imprimiendo o guardando como PDF, en dos copias (D10).
export function MiGuia({ id }: { id: number }) {
  const [guia, setGuia] = useState<Guia | null>(null);
  const [error, setError] = useState<{ noExiste: boolean; mensaje: string } | null>(null);

  useEffect(() => {
    let vigente = true;
    llamar(api.GET("/ferreteria/guias/{id}", { params: { path: { id } } }))
      .then((g) => vigente && setGuia(g))
      .catch(
        (e) =>
          vigente &&
          setError({ noExiste: esErrorApi(e, 404), mensaje: e instanceof Error ? e.message : "No pudimos cargar la guía." }),
      );
    return () => {
      vigente = false;
    };
  }, [id]);

  if (error?.noExiste) {
    return (
      <Seccion>
        <EstadoVacio
          icono={Truck}
          titulo="No encontramos esta guía"
          descripcion="Puede que el enlace esté incompleto o que el proveedor la haya reemplazado por otra."
          accion={{ href: "/mis-pedidos", texto: "Ver mis pedidos" }}
        />
      </Seccion>
    );
  }
  if (error) return <Alerta>{error.mensaje}</Alerta>;
  if (!guia) return <div aria-label="Cargando guía" className="h-64 animate-pulse rounded-xl bg-white" />;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <p className="text-sm text-zinc-700">Para guardarla, imprime y elige &quot;Guardar como PDF&quot;.</p>
        <Boton variante="secundario" onClick={() => window.print()}>
          <Printer className="mr-1.5 size-4" aria-hidden="true" /> Imprimir o descargar
        </Boton>
      </div>
      <DocumentoGuia g={guia} etiqueta="Original — cliente" />
      <div className="hidden print:block">
        <p className="my-3 border-t border-dashed border-zinc-400 text-center text-[10px] text-zinc-400">Cortar aquí</p>
        <DocumentoGuia g={guia} etiqueta="Copia — distribuidora" />
      </div>
    </div>
  );
}

function DocumentoGuia({ g, etiqueta }: { g: Guia; etiqueta: string }) {
  const d = g.datos;
  return (
    <Seccion className="text-sm print:break-inside-avoid print:border-0 print:p-0 print:text-xs">
      <header className="mb-4 flex items-start justify-between gap-4 border-b border-zinc-200 pb-3">
        <div className="flex items-center gap-3">
          <Logo tamano={36} className="ring-1 ring-zinc-200" />
          <div>
            <p className="font-semibold">{d.sucursal}</p>
            <p className="text-xs text-zinc-600">Guía de despacho</p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-lg font-bold print:text-base">{g.numero}</p>
          <p className="text-zinc-600">{formatoFechaHora(g.creado_en)}</p>
          <p className="text-zinc-600">Pedido #{d.pedido_id}</p>
          <p className="hidden text-[10px] font-medium tracking-wide text-zinc-500 uppercase print:block">{etiqueta}</p>
        </div>
      </header>

      <dl className="mb-4 grid gap-3 sm:grid-cols-2 print:grid-cols-2">
        <div>
          <dt className="text-xs text-zinc-600">Cliente</dt>
          <dd className="font-medium">{d.cliente.razon_social}</dd>
          {d.cliente.documento && <dd className="text-zinc-700">{d.cliente.documento}</dd>}
          <dd className="text-zinc-700">{d.cliente.telefono}</dd>
        </div>
        <div>
          <dt className="text-xs text-zinc-600">Entregar en</dt>
          <dd>{d.entrega.direccion}</dd>
          {d.entrega.municipio && <dd className="text-zinc-700">{d.entrega.municipio}</dd>}
          {d.forma_pago && <dd className="text-zinc-700">{d.forma_pago === "contado" ? "De contado" : "A crédito"}</dd>}
        </div>
      </dl>

      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="border-b border-zinc-200 text-xs text-zinc-600">
            <tr>
              <th className="py-1.5 pr-2 font-medium">Producto</th>
              <th className="py-1.5 pr-2 text-right font-medium">Cant.</th>
              <th className="py-1.5 pr-2 text-right font-medium">Precio</th>
              <th className="py-1.5 pr-2 text-right font-medium">Desc.</th>
              <th className="py-1.5 pr-2 text-right font-medium">IVA</th>
              <th className="py-1.5 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {d.lineas.map((l, i) => (
              <tr key={i}>
                <td className="py-1.5 pr-2">
                  {l.nombre}
                  <span className="block text-xs text-zinc-600">{l.sku}</span>
                </td>
                <td className="py-1.5 pr-2 text-right whitespace-nowrap tabular-nums">
                  {l.cantidad} <span className="text-xs text-zinc-600">{l.unidad}</span>
                </td>
                <td className="py-1.5 pr-2 text-right whitespace-nowrap tabular-nums">{formatoCOP(l.precio)}</td>
                <td className="py-1.5 pr-2 text-right whitespace-nowrap tabular-nums">
                  {l.descuento > 0 ? `−${formatoCOP(l.descuento)}` : "—"}
                </td>
                <td className="py-1.5 pr-2 text-right whitespace-nowrap tabular-nums">{formatoCOP(l.iva)}</td>
                <td className="py-1.5 text-right whitespace-nowrap tabular-nums">{formatoCOP(l.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="mt-2 flex flex-col items-end gap-0.5 border-t border-zinc-200 pt-2">
        <Fila texto="Subtotal" valor={formatoCOP(d.totales.subtotal)} />
        {d.totales.descuento > 0 && <Fila texto="Descuento (bono)" valor={`−${formatoCOP(d.totales.descuento)}`} />}
        <Fila texto="IVA" valor={formatoCOP(d.totales.iva)} />
        <Fila texto="Total" valor={formatoCOP(d.totales.total)} fuerte />
      </dl>
      {g.notas && <p className="mt-3 text-zinc-700">Notas: {g.notas}</p>}

      <footer className="mt-10 grid grid-cols-2 gap-8 text-xs text-zinc-600 print:mt-8">
        <div>
          <p className="border-t border-zinc-400 pt-1">Despacha: {g.despachador_nombre}</p>
          <p>C.C. {g.despachador_cedula ?? "________________"}</p>
        </div>
        <div>
          <p className="border-t border-zinc-400 pt-1">Recibe (nombre):</p>
          <p>C.C. ________________ Fecha: ________</p>
        </div>
      </footer>
    </Seccion>
  );
}

function Fila({ texto, valor, fuerte }: { texto: string; valor: string; fuerte?: boolean }) {
  return (
    <div className={`flex gap-6 ${fuerte ? "font-bold" : ""}`}>
      <dt className={fuerte ? "" : "text-zinc-600"}>{texto}</dt>
      <dd className="w-28 text-right tabular-nums">{valor}</dd>
    </div>
  );
}
