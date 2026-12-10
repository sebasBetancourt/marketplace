import type { Metadata } from "next";
import { Migas } from "@/components/Migas";
import { PageHeader } from "@/components/PageHeader";
import { EnviarPedido } from "@/features/pedidos/EnviarPedido";
import { SoloFerreteria } from "@/features/pedidos/SoloFerreteria";

export const metadata: Metadata = { title: "Enviar pedido", robots: { index: false } };

export default function EnviarPedidoPage() {
  return (
    <>
      <Migas items={[{ href: "/carrito", texto: "Carrito" }, { texto: "Enviar pedido" }]} />
      <PageHeader titulo="Enviar pedido" />
      <SoloFerreteria desde="/carrito/enviar">
        <EnviarPedido />
      </SoloFerreteria>
    </>
  );
}
