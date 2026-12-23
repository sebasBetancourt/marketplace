"use client";

import { MessageCircle, Printer, Wallet } from "lucide-react";
import { useEffect, useState } from "react";
import { EstadoVacio } from "@/components/EstadoVacio";
import { Seccion } from "@/components/Seccion";
import { Alerta } from "@/components/ui/Alerta";
import { Boton } from "@/components/ui/Boton";
import type { components } from "@/lib/api/schema";
import { api } from "@/lib/api/client";
import { esErrorApi, llamar } from "@/lib/api/errores";
import { formatoDia } from "@/lib/fecha";
import { formatoCOP } from "@/lib/formato";

type Estado = components["schemas"]["EstadoCuentaCliente"];
type PorSucursal = Estado["sucursales"][number];
type Cuenta = PorSucursal["cuentas"][number];

const textoEstado: Record<Cuenta["estado"], string> = {
  por_entregar: "Por entregar",
  al_dia: "Al día",
  vencida: "Vencida",
  pagada: "Pagada",
  anulada: "Anulada",
};

function nombreCuenta(c: Cuenta) {
  return c.pedido_id !== null ? `Pedido #${c.pedido_id}` : `Factura ${c.numero_externo ?? ""}`;
}

// Estado de cuenta de la ferretería con cada proveedor (docs/plan-fase3-cartera.md,
// D11): lo que debe, cuándo vence, sus pagos, saldo a favor y cupo.
export function EstadoCuenta() {
  const [datos, setDatos] = useState<Estado | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vigente = true;
    llamar(api.GET("/ferreteria/estado-cuenta"))
      .then((d) => vigente && setDatos(d))
      .catch((e) => vigente && setError(esErrorApi(e) ? e.message : "No pudimos cargar tu estado de cuenta."));
    return () => {
      vigente = false;
    };
  }, []);

  if (error) return <Alerta>{error}</Alerta>;
  if (!datos) return <div aria-label="Cargando" className="h-64 animate-pulse rounded-xl bg-white" />;

  if (datos.sucursales.length === 0) {
    return (
      <Seccion>
        <EstadoVacio
          icono={Wallet}
          titulo="No tienes compras a crédito"
          descripcion="Cuando un proveedor te venda a crédito, aquí verás lo que debes, cuándo vence y tus pagos."
          accion={{ href: "/mis-pedidos", texto: "Ver mis pedidos" }}
        />
      </Seccion>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <p className="text-sm text-zinc-700">Corte al {formatoDia(datos.fecha)}.</p>
        <Boton variante="secundario" onClick={() => window.print()}>
          <Printer className="mr-1.5 size-4" aria-hidden="true" /> Imprimir
        </Boton>
      </div>
      {datos.sucursales.map((s) => (
        <Proveedor key={s.sucursal_id} s={s} />
      ))}
    </div>
  );
}

function Proveedor({ s }: { s: PorSucursal }) {
  const abiertas = s.cuentas.filter((c) => c.estado !== "pagada" && c.estado !== "anulada");
  const pagadas = s.cuentas.filter((c) => c.estado === "pagada");
  const whatsapp = s.whatsapp?.replace(/\D/g, "");
  const mensaje = encodeURIComponent("Hola, te escribo por mi estado de cuenta en S.T.A.R.");

  return (
    <Seccion className="print:break-inside-avoid">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-bold text-zinc-900">{s.sucursal}</h2>
        {whatsapp && (
          <a
            href={`https://wa.me/${whatsapp}?text=${mensaje}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-marca-texto hover:underline print:hidden"
          >
            <MessageCircle className="size-4" aria-hidden="true" /> Escribirles
          </a>
        )}
      </div>

      <dl className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Dato titulo="Debes" valor={formatoCOP(s.saldo)} fuerte />
        <Dato titulo="Vencido" valor={formatoCOP(s.vencido)} rojo={s.vencido > 0} />
        <Dato titulo="Saldo a favor" valor={formatoCOP(s.saldo_favor)} />
        <Dato
          titulo={s.forma_pago === "credito" && s.plazo_dias ? `Cupo · crédito a ${s.plazo_dias} días` : "Cupo"}
          valor={s.cupo?.limite != null ? formatoCOP(Math.max(s.cupo.disponible ?? 0, 0)) : "Sin cupo"}
          pie={s.cupo?.limite != null ? `disponible de ${formatoCOP(s.cupo.limite)}` : undefined}
        />
      </dl>

      {s.cuentas.some((c) => c.bono_en_riesgo) && (
        <div className="mb-4">
          <Alerta tipo="aviso">
            Tienes bonos que se pierden si no pagas a tiempo: {formatoCOP(s.cuentas.reduce((t, c) => t + (c.bono_en_riesgo?.valor ?? 0), 0))}. Mira las fechas abajo.
          </Alerta>
        </div>
      )}

      {s.vencido > 0 && (
        <div className="mb-4">
          <Alerta>
            Tienes {formatoCOP(s.vencido)} vencidos con {s.sucursal}. Comunícate con ellos para ponerte al día.
          </Alerta>
        </div>
      )}

      {abiertas.length === 0 ? (
        <p className="text-sm text-zinc-600">No le debes nada a {s.sucursal}.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-zinc-200 text-xs text-zinc-600">
              <tr>
                <th className="py-2 pr-3 font-semibold">Compra</th>
                <th className="py-2 pr-3 font-semibold">Vence</th>
                <th className="py-2 pr-3 text-right font-semibold">Total</th>
                <th className="py-2 text-right font-semibold">Debes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {abiertas.map((c) => (
                <tr key={c.id}>
                  <td className="py-2.5 pr-3">
                    <span className="font-semibold text-zinc-900">{nombreCuenta(c)}</span>
                    <span className="block text-xs text-zinc-600">{formatoDia(c.fecha)}</span>
                  </td>
                  <td className="py-2.5 pr-3">
                    <span className={c.estado === "vencida" ? "font-semibold text-red-700" : ""}>
                      {c.vence_en ? formatoDia(c.vence_en) : "Al entregar empieza el plazo"}
                    </span>
                    <span className="block text-xs text-zinc-600">{textoEstado[c.estado]}</span>
                    {c.bono_en_riesgo && (
                      <span className="mt-1 block text-xs font-semibold text-amber-900">
                        Paga hasta el {formatoDia(c.bono_en_riesgo.fecha_limite)} para no perder {formatoCOP(c.bono_en_riesgo.valor)} de bono
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 text-right tabular-nums text-zinc-600">{formatoCOP(c.total)}</td>
                  <td className="py-2.5 text-right font-bold tabular-nums">{formatoCOP(c.saldo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {s.recibos.length > 0 && (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer font-semibold text-zinc-800">Tus pagos ({s.recibos.length})</summary>
          <ul className="mt-2 divide-y divide-zinc-100">
            {s.recibos.map((r) => (
              <li key={r.id} className={`flex items-baseline justify-between gap-3 py-2 ${r.anulado ? "text-zinc-400" : ""}`}>
                <span>
                  {r.numero} · {formatoDia(r.fecha)} · {r.medio === "efectivo" ? "Efectivo" : "Transferencia"}
                  {r.anulado && " · Anulado"}
                </span>
                <span className={`tabular-nums ${r.anulado ? "line-through" : "font-semibold"}`}>{formatoCOP(r.valor)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {pagadas.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-semibold text-zinc-800">Compras pagadas ({pagadas.length})</summary>
          <ul className="mt-2 divide-y divide-zinc-100">
            {pagadas.map((c) => (
              <li key={c.id} className="flex items-baseline justify-between gap-3 py-2">
                <span>
                  {nombreCuenta(c)} · {formatoDia(c.fecha)}
                </span>
                <span className="tabular-nums">{formatoCOP(c.total)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Seccion>
  );
}

function Dato({ titulo, valor, pie, fuerte, rojo }: { titulo: string; valor: string; pie?: string; fuerte?: boolean; rojo?: boolean }) {
  return (
    <div className="rounded-lg border border-zinc-200 p-3">
      <dt className="text-xs text-zinc-600">{titulo}</dt>
      <dd className={`tabular-nums ${fuerte ? "text-xl font-extrabold" : "font-semibold"} ${rojo ? "text-red-700" : "text-zinc-900"}`}>
        {valor}
      </dd>
      {pie && <dd className="text-xs text-zinc-600">{pie}</dd>}
    </div>
  );
}
