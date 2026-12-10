// Pesos colombianos sin decimales: $ 25.000
const cop = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });

export function formatoCOP(valor: number) {
  return cop.format(valor);
}
