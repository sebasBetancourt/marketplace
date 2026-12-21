import type { Metadata } from "next";
import { PageHeader } from "@/components/PageHeader";
import { EstadoCuenta } from "@/features/ferreteria/EstadoCuenta";
import { SoloFerreteria } from "@/features/pedidos/SoloFerreteria";

export const metadata: Metadata = { title: "Estado de cuenta", robots: { index: false } };

export default function EstadoDeCuentaPage() {
  return (
    <>
      <PageHeader titulo="Estado de cuenta" descripcion="Lo que debes a cada proveedor, cuándo vence y tus pagos." />
      <SoloFerreteria desde="/estado-de-cuenta">
        <EstadoCuenta />
      </SoloFerreteria>
    </>
  );
}
