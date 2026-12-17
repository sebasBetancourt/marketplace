import type { components } from "@/lib/api/schema";

export type DatosFiscales = components["schemas"]["DatosFiscales"];
export type MiFerreteria = { fiscal: DatosFiscales; bloqueos: components["schemas"]["Bloqueo"][] };
export type DatosFiscalesEntrada = components["schemas"]["DatosFiscalesEntrada"];
export type Municipio = components["schemas"]["Municipio"];
export type Responsabilidad = components["schemas"]["Responsabilidad"];

// Mismo algoritmo de la DIAN que la API (platform/documento), que es la que
// decide: aquí solo se muestra el dígito de verificación mientras se escribe.
// El panel tiene una copia igual (dashboard/src/features/clientes/documento.ts).
const pesos = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];

export function limpiarNumero(texto: string) {
  return texto.replace(/[.,\s]/g, "").split("-")[0].replace(/^0+/, "");
}

export function digitoVerificacion(nit: string): number | null {
  if (!/^\d{1,15}$/.test(nit)) return null;
  let suma = 0;
  for (let i = 0; i < nit.length; i++) suma += Number(nit[nit.length - 1 - i]) * pesos[i];
  const r = suma % 11;
  return r < 2 ? r : 11 - r;
}

export const tiposDocumento: { valor: string; texto: string }[] = [
  { valor: "31", texto: "NIT" },
  { valor: "13", texto: "Cédula de ciudadanía" },
  { valor: "22", texto: "Cédula de extranjería" },
  { valor: "41", texto: "Pasaporte" },
  { valor: "42", texto: "Documento extranjero" },
  { valor: "47", texto: "PEP" },
  { valor: "48", texto: "PPT (Permiso por Protección Temporal)" },
];

export const responsabilidades: { valor: Responsabilidad; texto: string; ayuda: string }[] = [
  { valor: "O-13", texto: "Gran contribuyente", ayuda: "Designado así por la DIAN." },
  { valor: "O-15", texto: "Autorretenedor", ayuda: "Te practicas a ti mismo la retención en la fuente." },
  { valor: "O-23", texto: "Agente de retención de IVA", ayuda: "Retienes IVA a tus proveedores." },
  { valor: "O-47", texto: "Régimen simple de tributación", ayuda: "Estás inscrito en el régimen SIMPLE." },
];

export const textoFaltante: Record<string, string> = {
  tipo_persona: "tipo de persona",
  documento: "documento",
  municipio: "municipio",
  email_facturacion: "correo de facturación",
};

export function nombreTipoDocumento(codigo: string | null) {
  return tiposDocumento.find((t) => t.valor === codigo)?.texto ?? "Documento";
}
