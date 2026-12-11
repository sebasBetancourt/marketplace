import { ClipboardCheck, Handshake, MapPin, ShoppingCart, type LucideIcon } from "lucide-react";

// Beneficios de comprar en S.T.A.R. Solo promesas que el sistema cumple hoy.
export const beneficios: { icono: LucideIcon; titulo: string; texto: string }[] = [
  { icono: ShoppingCart, titulo: "Un solo pedido", texto: "a varios proveedores a la vez" },
  { icono: Handshake, titulo: "Precio de mayorista", texto: "lo acuerdas con cada proveedor" },
  { icono: ClipboardCheck, titulo: "Sigue tu pedido", texto: "el estado de cada proveedor en tu cuenta" },
  { icono: MapPin, titulo: "Proveedores de la región", texto: "cerca de tu ferretería en Nariño" },
];

// Franja amarilla bajo el encabezado.
export function FranjaBeneficios() {
  return (
    <div className="bg-gradient-to-r from-marca via-marca/80 to-amber-100 text-marca-contraste">
      <ul className="mx-auto flex max-w-7xl gap-8 overflow-x-auto px-4 py-2 [scrollbar-width:none] lg:justify-center [&::-webkit-scrollbar]:hidden">
        {beneficios.map(({ icono: Icono, titulo, texto }) => (
          <li key={titulo} className="flex shrink-0 items-center gap-2.5">
            <Icono className="size-6 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="leading-tight">
              <span className="block text-xs font-bold tracking-wide uppercase">{titulo}</span>
              <span className="block text-xs">{texto}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
