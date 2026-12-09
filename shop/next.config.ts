import type { NextConfig } from "next";

// URL de la API de Go. En el servidor de Next se usa directo; desde el navegador
// se llega por /api/*, que se reescribe aquí para que la cookie de sesión sea
// del mismo origen que la tienda.
const apiUrl = process.env.API_URL ?? "http://localhost:8080";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${apiUrl}/:path*` }];
  },
};

export default nextConfig;
