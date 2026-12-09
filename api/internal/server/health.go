package server

import (
	"context"
	"log/slog"
	"net/http"
	"time"

	"github.com/sebasBetancourt/marketplace/api/internal/platform/httpx"
)

type healthResponse struct {
	Status string `json:"status"`
}

// health responde si el proceso está vivo. No toca la base de datos, para que
// un problema en Postgres no haga que la plataforma reinicie la API en bucle.
func health(w http.ResponseWriter, _ *http.Request) {
	httpx.WriteJSON(w, http.StatusOK, healthResponse{Status: "ok"})
}

// ready responde si la API puede atender peticiones: la base de datos responde.
func ready(logger *slog.Logger, db Pinger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()

		if err := db.Ping(ctx); err != nil {
			logger.Error("health: la base de datos no responde", "error", err)
			httpx.WriteError(w, http.StatusServiceUnavailable, "db_no_disponible", "La base de datos no responde")
			return
		}

		httpx.WriteJSON(w, http.StatusOK, healthResponse{Status: "ok"})
	}
}
