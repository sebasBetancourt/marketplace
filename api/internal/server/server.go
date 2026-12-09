// Package server arma el router HTTP: middlewares globales y rutas de cada módulo.
package server

import (
	"context"
	"log/slog"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/usuarios"
)

// Pinger es lo único que el health necesita de la base de datos.
// Así se puede probar el servidor sin un Postgres real.
type Pinger interface {
	Ping(ctx context.Context) error
}

type Deps struct {
	Logger   *slog.Logger
	DB       Pinger
	Auth     *auth.Handler
	Usuarios *usuarios.Handler
}

func New(d Deps) http.Handler {
	r := chi.NewRouter()

	r.Use(middleware.RequestID)
	// RealIP confía en X-Forwarded-For: la API debe estar detrás de un proxy
	// (Railway, Render, Nginx) y nunca expuesta directamente. El bloqueo de
	// login por IP depende de esto.
	r.Use(middleware.RealIP)
	r.Use(requestLogger(d.Logger))
	r.Use(middleware.Recoverer)

	r.Get("/health", health)
	r.Get("/health/ready", ready(d.Logger, d.DB))

	// Todo lo que sigue conoce la sesión, si la hay.
	r.Group(func(r chi.Router) {
		r.Use(d.Auth.Autenticar)
		r.Route("/auth", d.Auth.Routes)
		r.Route("/roles", d.Usuarios.RoutesRoles)
		r.Route("/usuarios", d.Usuarios.Routes)
	})

	return r
}

func requestLogger(logger *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			start := time.Now()
			ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)

			next.ServeHTTP(ww, r)

			logger.Info("request",
				"method", r.Method,
				"path", r.URL.Path,
				"status", ww.Status(),
				"bytes", ww.BytesWritten(),
				"duration", time.Since(start),
				"request_id", middleware.GetReqID(r.Context()),
				"ip", r.RemoteAddr,
			)
		})
	}
}
