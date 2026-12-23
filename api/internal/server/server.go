// Package server arma el router HTTP: middlewares globales y rutas de cada módulo.
package server

import (
	"context"
	"log/slog"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"github.com/sebasBetancourt/marketplace/api/internal/archivos"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/bonos"
	"github.com/sebasBetancourt/marketplace/api/internal/caja"
	"github.com/sebasBetancourt/marketplace/api/internal/carrito"
	"github.com/sebasBetancourt/marketplace/api/internal/cartera"
	"github.com/sebasBetancourt/marketplace/api/internal/catalogo"
	"github.com/sebasBetancourt/marketplace/api/internal/categorias"
	"github.com/sebasBetancourt/marketplace/api/internal/clientes"
	"github.com/sebasBetancourt/marketplace/api/internal/despachos"
	"github.com/sebasBetancourt/marketplace/api/internal/facturacion"
	"github.com/sebasBetancourt/marketplace/api/internal/informes"
	"github.com/sebasBetancourt/marketplace/api/internal/mora"
	"github.com/sebasBetancourt/marketplace/api/internal/mostrador"
	"github.com/sebasBetancourt/marketplace/api/internal/pedidos"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/limite"
	"github.com/sebasBetancourt/marketplace/api/internal/productos"
	"github.com/sebasBetancourt/marketplace/api/internal/proveedores"
	"github.com/sebasBetancourt/marketplace/api/internal/stock"
	"github.com/sebasBetancourt/marketplace/api/internal/sucursales"
	"github.com/sebasBetancourt/marketplace/api/internal/usuarios"
	"github.com/sebasBetancourt/marketplace/api/internal/vendedores"
)

// Pinger es lo único que el health necesita de la base de datos.
// Así se puede probar el servidor sin un Postgres real.
type Pinger interface {
	Ping(ctx context.Context) error
}

// Límite global: 300 peticiones por minuto por IP. Holgado para el uso normal
// del dashboard (que hace varias consultas por pantalla) y para redes donde
// muchas personas comparten IP; corta scripts que barren la API.
const (
	limiteGlobal        = 300
	ventanaLimiteGlobal = time.Minute
	// Ninguna petición debería tardar más; si pasa, se corta y se libera la conexión.
	timeoutPeticion = 60 * time.Second
)

type Deps struct {
	Produccion bool
	// Cuántos proxies propios hay delante de la API (ver ipReal).
	ProxiesConfiables int
	Logger            *slog.Logger
	DB                Pinger
	Auth              *auth.Handler
	Usuarios          *usuarios.Handler
	Productos         *productos.Handler
	Categorias        *categorias.Handler
	Catalogo          *catalogo.Handler
	Carrito           *carrito.Handler
	Pedidos           *pedidos.Handler
	Clientes          *clientes.Handler
	Proveedores       *proveedores.Handler
	Stock             *stock.Handler
	Bonos             *bonos.Handler
	Sucursales        *sucursales.Handler
	Cartera           *cartera.Handler
	Despachos         *despachos.Handler
	Caja              *caja.Handler
	Mostrador         *mostrador.Handler
	Vendedores        *vendedores.Handler
	Informes          *informes.Handler
	Mora              *mora.Handler
	Facturacion       *facturacion.Handler
	Archivos          *archivos.Almacen
}

func New(d Deps) http.Handler {
	r := chi.NewRouter()

	r.Use(middleware.RequestID)
	// La IP real del cliente: de ella dependen los límites y la auditoría.
	r.Use(ipReal(d.ProxiesConfiables))
	r.Use(requestLogger(d.Logger))
	r.Use(middleware.Recoverer)
	r.Use(cabecerasSeguridad(d.Produccion))

	r.NotFound(noEncontrada)
	r.MethodNotAllowed(metodoNoPermitido)

	// El health queda fuera del límite: lo consulta la plataforma de deploy.
	r.Get("/health", health)
	r.Get("/health/ready", ready(d.Logger, d.DB))

	r.Group(func(r chi.Router) {
		r.Use(limite.PorIP(limiteGlobal, ventanaLimiteGlobal))
		r.Use(middleware.Timeout(timeoutPeticion))
		// Todo lo que sigue conoce la sesión, si la hay.
		r.Use(d.Auth.Autenticar)
		r.Route("/auth", d.Auth.Routes)
		r.Route("/roles", d.Usuarios.RoutesRoles)
		r.Route("/perfiles", d.Usuarios.RoutesPerfiles)
		r.Route("/usuarios", d.Usuarios.Routes)
		r.Route("/productos", d.Productos.Routes)
		r.Route("/categorias", d.Categorias.Routes)
		r.Route("/catalogo", d.Catalogo.Routes)
		r.Route("/carrito", d.Carrito.Routes)
		r.Route("/pedidos", d.Pedidos.Routes)
		r.Route("/clientes", d.Clientes.Routes)
		r.Route("/municipios", d.Clientes.RoutesMunicipios)
		r.Route("/ferreteria", func(r chi.Router) {
			d.Clientes.RoutesFerreteria(r)
			if d.Cartera != nil {
				d.Cartera.RoutesTienda(r)
			}
			if d.Despachos != nil {
				d.Despachos.RoutesTienda(r)
			}
			if d.Facturacion != nil {
				d.Facturacion.RoutesTienda(r)
			}
		})
		if d.Despachos != nil {
			r.Route("/despachos", d.Despachos.RoutesDespachos)
			r.Route("/guias", d.Despachos.RoutesGuias)
		}
		r.Route("/proveedores", d.Proveedores.Routes)
		r.Route("/sucursales", d.Sucursales.Routes)
		if d.Cartera != nil {
			r.Route("/cartera", d.Cartera.Routes)
			r.Route("/cuentas-bancarias", d.Cartera.RoutesCuentasBancarias)
		}
		if d.Caja != nil {
			r.Route("/caja", d.Caja.Routes)
		}
		if d.Mostrador != nil {
			r.Route("/mostrador", d.Mostrador.Routes)
		}
		if d.Facturacion != nil {
			r.Route("/facturacion", d.Facturacion.Routes)
			r.Route("/integraciones", d.Facturacion.RoutesIntegraciones)
			r.Route("/compras", d.Facturacion.RoutesCompras)
			r.Route("/terceros", d.Facturacion.RoutesTerceros)
		}
		if d.Vendedores != nil {
			r.Route("/vendedores", d.Vendedores.Routes)
		}
		if d.Informes != nil {
			r.Route("/informes", d.Informes.Routes)
		}
		if d.Mora != nil {
			r.Route("/mora", d.Mora.Routes)
		}
		if d.Stock != nil {
			r.Route("/stock", d.Stock.Routes)
		}
		if d.Bonos != nil {
			r.Route("/bonos", d.Bonos.Routes)
			r.Route("/billetera", d.Bonos.RoutesBilletera)
		}
		if d.Archivos != nil {
			r.Get("/archivos/{nombre}", d.Archivos.Servir)
		}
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
