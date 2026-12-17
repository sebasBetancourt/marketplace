import type { NextConfig } from "next";

// URL de la API de Go. En el servidor de Next se usa directo; desde el navegador
// se llega por /api/*, que se reescribe aquí para que la cookie de sesión sea
// del mismo origen que la tienda.
const apiUrl = process.env.API_URL ?? "http://localhost:8080";
const esDev = process.env.NODE_ENV === "development";

// sha256 de "color:transparent". Verificar con:
//   printf 'color:transparent' | openssl dgst -sha256 -binary | base64
const hashColorTransparente = "sha256-zlqnbDt84zf1iSefLU/ImC54isoprH/MRiVZGskwexk=";

// Cabeceras de seguridad de todas las páginas. Ver docs/seguridad.md.
const csp = [
  "default-src 'self'",
  // 'unsafe-inline': Next mete inline los datos de hidratación (self.__next_f).
  // La alternativa son nonces, que obligan a renderizar cada página en cada
  // visita y apagan el prerenderizado parcial (ver docs/seguridad.md).
  `script-src 'self' 'unsafe-inline'${esDev ? " 'unsafe-eval'" : ""}`,
  // Producción: next/image pone style="color:transparent" en cada <img>, y se
  // permite solo ese estilo exacto por su hash.
  // Desarrollo: Next inyecta estilos inline (indicador de dev tools, overlay de
  // errores, HMR). OJO: si style-src tiene un hash, el navegador IGNORA
  // 'unsafe-inline', por eso en desarrollo va solo 'unsafe-inline' sin el hash.
  esDev ? "style-src 'self' 'unsafe-inline'" : `style-src 'self' 'unsafe-hashes' '${hashColorTransparente}'`,
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "upgrade-insecure-requests",
].join("; ");

const cabecerasSeguridad = [
  { key: "Content-Security-Policy", value: csp },
  // No adivinar tipos de contenido: un archivo nunca se ejecuta como otra cosa.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Nadie mete la tienda en un iframe (clickjacking). Igual que frame-ancestors.
  { key: "X-Frame-Options", value: "DENY" },
  // A otros sitios solo llega el dominio, no la ruta (que puede tener búsquedas).
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // La tienda no usa cámara, micrófono ni pagos del navegador. La ubicación solo
  // la pide la propia tienda ("Mi ferretería" → "Usar mi ubicación actual"),
  // nunca un iframe ni otro sitio.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(self), payment=(), usb=(), interest-cohort=()",
  },
  // Una ventana abierta desde otro sitio no puede manipular la tienda.
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // Solo HTTPS durante 2 años. En local no hay HTTPS.
  ...(esDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  experimental: {
    sri: { algorithm: "sha256" },
  },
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
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: cabecerasSeguridad,
      },
    ];
  },
};

export default nextConfig;
