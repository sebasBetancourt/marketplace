// Dirección del dashboard (panel de proveedores y administración). Es otro
// sitio: la sesión de la tienda no sirve allá y hay que ingresar de nuevo.
export const urlDashboard = (process.env.NEXT_PUBLIC_DASHBOARD_URL ?? "http://localhost:5173").replace(/\/$/, "");
export const urlLoginDashboard = `${urlDashboard}/login`;
