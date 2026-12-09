package server

import (
	"net/http"

	"github.com/sebasBetancourt/marketplace/api/internal/platform/httpx"
)

// cabecerasSeguridad endurece todas las respuestas. La API solo devuelve JSON,
// así que se le niega al navegador cualquier otra interpretación.
func cabecerasSeguridad(produccion bool) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			h := w.Header()
			// No adivinar el tipo de contenido: un JSON nunca se ejecuta como HTML o script.
			h.Set("X-Content-Type-Options", "nosniff")
			// Nada se carga ni se ejecuta desde una respuesta de la API, y nadie la mete en un iframe.
			h.Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
			h.Set("X-Frame-Options", "DENY")
			h.Set("Referrer-Policy", "no-referrer")
			// Otros sitios no pueden incrustar respuestas de la API.
			h.Set("Cross-Origin-Resource-Policy", "same-origin")
			// Las respuestas tienen datos personales: que no queden en cachés intermedios.
			h.Set("Cache-Control", "no-store")
			if produccion {
				// Solo HTTPS durante 2 años, también en subdominios.
				h.Set("Strict-Transport-Security", "max-age=63072000; includeSubDomains")
			}
			next.ServeHTTP(w, r)
		})
	}
}

func noEncontrada(w http.ResponseWriter, _ *http.Request) {
	httpx.WriteError(w, http.StatusNotFound, "ruta_no_encontrada", "La ruta no existe")
}

func metodoNoPermitido(w http.ResponseWriter, _ *http.Request) {
	httpx.WriteError(w, http.StatusMethodNotAllowed, "metodo_no_permitido", "Método no permitido en esta ruta")
}
