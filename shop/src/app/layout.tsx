import type { Metadata, Viewport } from "next";
import { Geist, Oswald } from "next/font/google";
import { Suspense } from "react";
import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";
import { ExigirCambioPassword } from "@/features/auth/ExigirCambioPassword";
import { CarritoProvider } from "@/features/carrito/CarritoProvider";
import { SesionProvider } from "@/lib/sesion";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

// Next descarga la fuente en el build y la sirve desde el propio dominio:
// no hace falta abrir la CSP a Google Fonts.
const oswald = Oswald({
  variable: "--font-oswald",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

export const metadata: Metadata = {
  title: {
    default: "S.T.A.R · Todo para tu ferretería",
    template: "%s · S.T.A.R",
  },
  description: "Todos los proveedores de ferretería en un solo lugar. Busca, compara y pide al por mayor.",
};

// Color de la barra del navegador en celulares.
export const viewport: Viewport = { themeColor: "#0a0a0a" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={`${geistSans.variable} ${oswald.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <SesionProvider>
          <CarritoProvider>
            {/* usePathname necesita Suspense con los componentes en caché. */}
            <Suspense fallback={null}>
              <ExigirCambioPassword />
            </Suspense>
            <Header />
            <main className="w-full flex-1 bg-zinc-100">
              <div className="mx-auto max-w-7xl px-4 py-6">{children}</div>
            </main>
            <Footer />
          </CarritoProvider>
        </SesionProvider>
      </body>
    </html>
  );
}
