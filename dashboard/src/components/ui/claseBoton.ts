// Clases de los botones del panel (docs/diseno.md), también para enlaces que
// se ven como botón.
export type VarianteBoton = 'primario' | 'marca' | 'secundario' | 'peligro' | 'texto'
export type TamanoBoton = 'slim' | 'mediano' | 'grande'

// Relieve del kit de admin (docs/diseno.md): borde con luz arriba y sombra
// abajo; al presionar queda hundido.
const estilos: Record<VarianteBoton, string> = {
  primario: 'bg-tinta font-semibold text-white shadow-boton-tinta hover:bg-[#2a2a2a] active:bg-black active:shadow-presionado',
  marca: 'bg-marca font-semibold text-marca-contraste shadow-boton-marca hover:bg-marca-hover active:shadow-presionado',
  secundario: 'bg-white font-medium text-zinc-900 shadow-boton hover:bg-zinc-50 active:bg-zinc-100 active:shadow-presionado',
  peligro: 'bg-red-700 font-semibold text-white shadow-boton-marca hover:bg-red-800 active:shadow-presionado',
  texto: 'font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900 active:bg-zinc-200',
}

const tamanos: Record<TamanoBoton, string> = {
  slim: 'gap-1 rounded-lg px-2.5 py-1 text-xs',
  mediano: 'gap-1.5 rounded-lg px-3 py-1.5 text-sm',
  grande: 'gap-2 rounded-xl px-4 py-2.5 text-sm',
}

// Para enlaces (<Link>, <a>) que se ven como botón.
export function claseBoton(variante: VarianteBoton = 'secundario', tamano: TamanoBoton = 'mediano') {
  return `inline-flex items-center justify-center font-titulo transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marca disabled:cursor-not-allowed disabled:opacity-50 ${tamanos[tamano]} ${estilos[variante]}`
}

