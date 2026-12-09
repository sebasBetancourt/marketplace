import createClient from "openapi-fetch";
import type { paths } from "@/lib/api/schema";

// Cliente tipado desde api/openapi/openapi.yaml. Regenerar con `pnpm gen:api`.
// En el servidor de Next se llama a la API directo; en el navegador, por el
// rewrite /api/* (ver next.config.ts), para que la cookie de sesión funcione.
export const api = createClient<paths>({
  baseUrl: typeof window === "undefined" ? (process.env.API_URL ?? "http://localhost:8080") : "/api",
  credentials: "include",
});
