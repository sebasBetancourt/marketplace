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

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sebasBetancourt/marketplace/api/internal/archivos"
	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/bonos"
	"github.com/sebasBetancourt/marketplace/api/internal/caja"
	"github.com/sebasBetancourt/marketplace/api/internal/carrito"
	"github.com/sebasBetancourt/marketplace/api/internal/cartera"
	"github.com/sebasBetancourt/marketplace/api/internal/catalogo"
	"github.com/sebasBetancourt/marketplace/api/internal/categorias"
	"github.com/sebasBetancourt/marketplace/api/internal/clientes"
	"github.com/sebasBetancourt/marketplace/api/internal/config"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/despachos"
	"github.com/sebasBetancourt/marketplace/api/internal/facturacion"
	"github.com/sebasBetancourt/marketplace/api/internal/facturacion/factus"
	"github.com/sebasBetancourt/marketplace/api/internal/informes"
	"github.com/sebasBetancourt/marketplace/api/internal/mora"
	"github.com/sebasBetancourt/marketplace/api/internal/mostrador"
	"github.com/sebasBetancourt/marketplace/api/internal/pedidos"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/cifrado"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/telefono"
	"github.com/sebasBetancourt/marketplace/api/internal/productos"
	"github.com/sebasBetancourt/marketplace/api/internal/proveedores"
	"github.com/sebasBetancourt/marketplace/api/internal/server"
	"github.com/sebasBetancourt/marketplace/api/internal/stock"
	"github.com/sebasBetancourt/marketplace/api/internal/sucursales"
	"github.com/sebasBetancourt/marketplace/api/internal/usuarios"
	"github.com/sebasBetancourt/marketplace/api/internal/vendedores"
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

	audit := auditoria.NuevoRegistrador(db.New(pool), logger)
	authSvc, err := nuevoAuth(cfg, pool, audit)
	if err != nil {
		return err
	}
	authHandler := auth.NuevoHandler(authSvc, cfg.IsProduction(), logger)
	usuariosHandler := usuarios.NuevoHandler(usuarios.NuevoService(pool, authSvc, audit), authHandler)
	media, err := archivos.Nuevo(cfg.MediaDir)
	if err != nil {
		return fmt.Errorf("carpeta de fotos: %w", err)
	}
	productosHandler := productos.NuevoHandler(productos.NuevoService(pool, audit, media), authHandler)
	categoriasHandler := categorias.NuevoHandler(categorias.NuevoService(pool, audit), authHandler)
	catalogoHandler := catalogo.NuevoHandler(catalogo.NuevoService(pool), authHandler)
	carritoHandler := carrito.NuevoHandler(carrito.NuevoService(pool), authHandler)
	clientesHandler := clientes.NuevoHandler(clientes.NuevoService(pool, authSvc, audit), authHandler)
	proveedoresHandler := proveedores.NuevoHandler(proveedores.NuevoService(pool, authSvc, audit), authHandler)
	stockHandler := stock.NuevoHandler(stock.NuevoService(pool, audit), authHandler)
	bonosHandler := bonos.NuevoHandler(bonos.NuevoService(pool, audit), authHandler)
	sucursalesHandler := sucursales.NuevoHandler(sucursales.NuevoService(pool, authSvc, audit), authHandler)
	carteraHandler := cartera.NuevoHandler(cartera.NuevoService(pool, audit, authSvc.NormalizarTelefono), authHandler)
	soportes, err := archivos.NuevoPrivado(cfg.SoportesDir)
	if err != nil {
		return fmt.Errorf("carpeta de soportes: %w", err)
	}
	// Las fotos de entrega van con los soportes: privadas, solo por la API.
	pedidosHandler := pedidos.NuevoHandler(pedidos.NuevoService(pool, audit), authHandler).ConFotos(soportes)
	despachosHandler := despachos.NuevoHandler(despachos.NuevoService(pool, audit), authHandler).ConFotos(soportes)
	cajaHandler := caja.NuevoHandler(caja.NuevoService(pool, audit), authHandler, soportes)
	mostradorHandler := mostrador.NuevoHandler(mostrador.NuevoService(pool, audit), authHandler)
	cif, err := cifrado.Nuevo(cfg.AuthEncryptionKey)
	if err != nil {
		return fmt.Errorf("cifrador: %w", err)
	}
	facturacionSvc := facturacion.NuevoService(pool, audit, cif, factus.Nuevo(), cfg.FactusURLSandbox, cfg.FactusURLProduccion, soportes, logger).
		ConTelefono(authSvc.NormalizarTelefono)
	facturacionHandler := facturacion.NuevoHandler(facturacionSvc, authHandler)
	moraSvc := mora.NuevoService(pool, audit, facturacionSvc, logger)
	moraHandler := mora.NuevoHandler(moraSvc, authHandler)
	informesHandler := informes.NuevoHandler(informes.NuevoService(pool, audit), authHandler)
	vendedoresHandler := vendedores.NuevoHandler(vendedores.NuevoService(pool, audit, authSvc.NormalizarTelefono), authHandler)

	srv := &http.Server{
		Addr: ":" + cfg.Port,
		Handler: server.New(server.Deps{
			Produccion: cfg.IsProduction(), ProxiesConfiables: cfg.TrustedProxies,
			Logger: logger, DB: pool, Auth: authHandler, Usuarios: usuariosHandler, Productos: productosHandler, Categorias: categoriasHandler,
			Catalogo: catalogoHandler,
			Carrito:  carritoHandler,
			Pedidos:  pedidosHandler,
			Clientes: clientesHandler, Proveedores: proveedoresHandler, Stock: stockHandler, Bonos: bonosHandler, Sucursales: sucursalesHandler, Cartera: carteraHandler, Despachos: despachosHandler, Caja: cajaHandler, Mostrador: mostradorHandler, Facturacion: facturacionHandler, Vendedores: vendedoresHandler, Informes: informesHandler, Mora: moraHandler, Archivos: media,
		}),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       60 * time.Second,
		WriteTimeout:      60 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    64 << 10, // 64 KiB: suficiente para cookies y cabeceras normales
	}

	// Registra los bonos vencidos al arrancar y cada hora (docs/bonos.md).
	bonos.IniciarVencimiento(ctx, pool, logger)
	// Reintenta los documentos electrónicos que quedaron "enviando" (docs/plan-fase6-7-facturacion.md, D9).
	go facturacionSvc.Trabajar(ctx)
	// Propone intereses de mora y registra la pérdida de bonos al arrancar y cada hora (docs/plan-fase10-mora-entrega.md).
	go moraSvc.Trabajar(ctx)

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

func nuevoAuth(cfg config.Config, pool *pgxpool.Pool, audit *auditoria.Registrador) (*auth.Service, error) {
	cif, err := cifrado.Nuevo(cfg.AuthEncryptionKey)
	if err != nil {
		return nil, fmt.Errorf("cifrador: %w", err)
	}
	tel, err := telefono.NuevoNormalizador(cfg.DefaultCountryCode)
	if err != nil {
		return nil, fmt.Errorf("teléfonos: %w", err)
	}
	return auth.NuevoService(pool, audit, cif, tel), nil
}
