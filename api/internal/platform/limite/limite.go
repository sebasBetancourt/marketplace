// Package limite limita la cantidad de peticiones por IP (rate limiting).
//
// Los contadores viven en memoria: sirven mientras la API corra en una sola
// instancia. Con varias instancias hay que pasarlos a Redis (httprate-redis)
// para que el límite sea compartido.
package limite

import (
	"math"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/httprate"

	"github.com/sebasBetancourt/marketplace/api/internal/platform/httpx"
)

// PorIP permite n peticiones por IP en la ventana (móvil). Al pasarse responde
// 429 con el formato de error de la API y Retry-After.
//
// La IP sale de RemoteAddr, así que el middleware RealIP debe ir antes. Las
// IPv6 se agrupan por /64: un atacante no puede rotar direcciones dentro de
// su propio bloque para saltarse el límite.
func PorIP(n int, ventana time.Duration) func(http.Handler) http.Handler {
	return httprate.Limit(n, ventana,
		httprate.WithKeyFuncs(httprate.KeyByIP),
		httprate.WithResponseHeaders(httprate.ResponseHeaders{
			Limit: "X-RateLimit-Limit", Remaining: "X-RateLimit-Remaining", Reset: "X-RateLimit-Reset",
			RetryAfter: "Retry-After", Increment: "",
		}),
		httprate.WithLimitHandler(func(w http.ResponseWriter, r *http.Request) {
			if w.Header().Get("Retry-After") == "" {
				w.Header().Set("Retry-After", strconv.Itoa(int(math.Ceil(ventana.Seconds()))))
			}
			httpx.WriteError(w, http.StatusTooManyRequests, "demasiadas_peticiones",
				"Demasiadas peticiones. Espera un momento e intenta de nuevo")
		}),
	)
}
