// Comando api arranca el servidor HTTP del marketplace.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/config"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/cifrado"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/telefono"
	"github.com/sebasBetancourt/marketplace/api/internal/server"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return fmt.Errorf("configuración inválida:\n%w", err)
	}

	logger := newLogger(cfg)
	slog.SetDefault(logger)

	// Ctrl+C o SIGTERM (lo que mandan Docker y Railway) cancelan ctx.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := database.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()

	authHandler, err := nuevoAuth(cfg, db.New(pool), logger)
	if err != nil {
		return err
	}

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           server.New(server.Deps{Logger: logger, DB: pool, Auth: authHandler}),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	serveErr := make(chan error, 1)
	go func() {
		logger.Info("servidor escuchando", "addr", srv.Addr, "env", cfg.Env)
		if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
			serveErr <- err
		}
	}()

	select {
	case err := <-serveErr:
		return fmt.Errorf("servidor: %w", err)
	case <-ctx.Done():
	}

	logger.Info("apagando servidor")

	// Da tiempo a que terminen las peticiones en curso.
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	return srv.Shutdown(shutdownCtx)
}

func newLogger(cfg config.Config) *slog.Logger {
	if cfg.IsProduction() {
		return slog.New(slog.NewJSONHandler(os.Stdout, nil))
	}
	return slog.New(slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelDebug}))
}

func nuevoAuth(cfg config.Config, q *db.Queries, logger *slog.Logger) (*auth.Handler, error) {
	cif, err := cifrado.Nuevo(cfg.AuthEncryptionKey)
	if err != nil {
		return nil, fmt.Errorf("cifrador: %w", err)
	}
	tel, err := telefono.NuevoNormalizador(cfg.DefaultCountryCode)
	if err != nil {
		return nil, fmt.Errorf("teléfonos: %w", err)
	}
	svc := auth.NuevoService(q, auditoria.NuevoRegistrador(q, logger), cif, tel)
	return auth.NuevoHandler(svc, cfg.IsProduction(), logger), nil
}
