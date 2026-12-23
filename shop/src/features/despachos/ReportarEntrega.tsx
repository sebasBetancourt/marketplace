"use client";

import { Camera, CheckCircle2 } from "lucide-react";
import { useState } from "react";
import { Seccion } from "@/components/Seccion";
import { Alerta } from "@/components/ui/Alerta";
import { Boton } from "@/components/ui/Boton";
import { formatoFechaHora } from "@/lib/fecha";

// Quien reparte, sin cuenta, reporta la entrega con una foto desde el enlace de
// la guía (fase 10, D7). Queda "por confirmar" hasta que la oficina la revise;
// el pedido no cambia de estado. La foto es privada: solo la ven el proveedor y la ferretería.
export function ReportarEntrega({ token, reportadaEn }: { token: string; reportadaEn: string | null }) {
  const [foto, setFoto] = useState<File | null>(null);
  const [nota, setNota] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState<string | null>(reportadaEn);

  async function enviar() {
    if (!foto) return setError("Toma la foto de la entrega.");
    setError(null);
    setEnviando(true);
    const body = new FormData();
    body.append("foto", foto);
    if (nota.trim()) body.append("nota", nota.trim());
    try {
      const res = await fetch(`/api/guias/publica/${encodeURIComponent(token)}/entrega`, { method: "POST", body });
      if (res.ok) {
        setListo(new Date().toISOString());
      } else {
        const cuerpo = await res.json().catch(() => null);
        if (res.status === 409) setListo(new Date().toISOString());
        else setError(cuerpo?.error?.message ?? "No pudimos enviar la foto. Intenta de nuevo.");
      }
    } catch {
      setError("No hay conexión. Revisa tu internet e intenta de nuevo.");
    } finally {
      setEnviando(false);
    }
  }

  if (listo) {
    return (
      <Seccion>
        <p className="flex items-center gap-2 font-semibold text-green-800">
          <CheckCircle2 className="size-5" aria-hidden="true" /> Entrega reportada
        </p>
        <p className="mt-1 text-sm text-zinc-700">
          Enviada el {formatoFechaHora(listo)}. La oficina la confirma; no tienes que hacer nada más.
        </p>
      </Seccion>
    );
  }

  return (
    <Seccion>
      <h2 className="mb-1 font-semibold">¿Ya entregaste?</h2>
      <p className="mb-3 text-sm text-zinc-700">Toma una foto de la mercancía en el local o de la guía firmada.</p>
      <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed border-zinc-400 px-3 py-5 text-sm font-semibold text-zinc-900 hover:border-zinc-600">
        <Camera className="size-5 shrink-0" aria-hidden="true" />
        <span className="truncate">{foto ? foto.name : "Tomar foto"}</span>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          capture="environment"
          className="sr-only"
          onChange={(e) => setFoto(e.target.files?.[0] ?? null)}
        />
      </label>
      <label className="mt-3 flex flex-col gap-1 text-sm">
        <span className="font-medium text-zinc-800">Nota (opcional)</span>
        <input
          value={nota}
          maxLength={500}
          onChange={(e) => setNota(e.target.value)}
          placeholder="Quién recibió, novedades…"
          className="rounded-lg border border-zinc-400 px-3 py-2 outline-none focus:border-tinta focus:ring-2 focus:ring-tinta/30"
        />
      </label>
      {error && (
        <div className="mt-3">
          <Alerta>{error}</Alerta>
        </div>
      )}
      <Boton className="mt-3 w-full" cargando={enviando} onClick={enviar}>
        Reportar entrega
      </Boton>
    </Seccion>
  );
}
