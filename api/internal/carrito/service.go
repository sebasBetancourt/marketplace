// Package carrito guarda el carrito de una ferretería con sesión. El de los
// visitantes vive en el navegador (localStorage) y se fusiona aquí al ingresar.
//
// La ferretería sale SIEMPRE de la sesión, nunca de la URL ni del body.
package carrito

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/catalogo"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

const (
	// Productos distintos en un carrito. Un pedido real de ferretería no llega a tanto.
	ItemsMaximo = 200
	// Unidades de un mismo producto.
	CantidadMaxima = 100_000
)

var ErrCarritoLleno = errors.New("el carrito llegó al máximo de productos")

type Service struct {
	pool *pgxpool.Pool
	q    *db.Queries
}

func NuevoService(pool *pgxpool.Pool) *Service {
	return &Service{pool: pool, q: db.New(pool)}
}

type Item struct {
	Producto   catalogo.Producto
	Cantidad   int32
	Disponible bool
}

// Bloqueos: las sucursales del carrito que tienen bloqueada a la ferretería.
func (s *Service) Bloqueos(ctx context.Context, clienteID int64) ([]catalogo.Bloqueo, error) {
	filas, err := s.q.BloqueosEnCarrito(ctx, clienteID)
	if err != nil {
		return nil, err
	}
	res := make([]catalogo.Bloqueo, len(filas))
	for i, f := range filas {
		res[i] = catalogo.NuevoBloqueo(f.Slug, f.Nombre, f.Whatsapp, f.MotivoBloqueo)
	}
	return res, nil
}

// Ver devuelve el carrito ordenado por distribuidora, con los precios que ve
// una ferretería con sesión.
func (s *Service) Ver(ctx context.Context, clienteID int64) ([]Item, error) {
	filas, err := s.q.ListarCarrito(ctx, clienteID)
	if err != nil {
		return nil, err
	}
	items := make([]Item, len(filas))
	for i, f := range filas {
		items[i] = Item{
			Producto: catalogo.Producto{
				ID: f.ProductoID, Slug: f.Slug, SKU: f.Sku, Nombre: f.Nombre, Marca: catalogo.PtrTexto(f.Marca),
				UnidadVenta: f.UnidadVenta,
				Categoria:   catalogo.Categoria(f.CategoriaSlug, f.CategoriaNombre),
				Proveedor:   catalogo.Referencia{Slug: f.ProveedorSlug, Nombre: f.ProveedorNombre, Ciudad: f.ProveedorCiudad},
				Precio:      catalogo.PrecioPara(f.Precio, f.IvaPct, f.VisibilidadPrecios, true),
			},
			Cantidad:   f.Cantidad,
			Disponible: f.Disponible,
		}
	}
	return items, nil
}

func validarCantidad(cantidad int32) error {
	if cantidad < 1 || cantidad > CantidadMaxima {
		return validacion.Nuevof("cantidad", "La cantidad debe estar entre 1 y %d", CantidadMaxima)
	}
	return nil
}

// Guardar pone la cantidad exacta de un producto (lo agrega si no estaba).
func (s *Service) Guardar(ctx context.Context, clienteID, productoID int64, cantidad int32) error {
	if err := validarCantidad(cantidad); err != nil {
		return err
	}
	otros, err := s.q.ContarOtrosItemsCarrito(ctx, db.ContarOtrosItemsCarritoParams{ClienteID: clienteID, ProductoID: productoID})
	if err != nil {
		return err
	}
	if otros >= ItemsMaximo {
		return ErrCarritoLleno
	}
	n, err := s.q.GuardarItemCarrito(ctx, db.GuardarItemCarritoParams{ClienteID: clienteID, ProductoID: productoID, Cantidad: cantidad})
	if err != nil {
		return err
	}
	if n == 0 {
		return auth.ErrNoEncontrado // no existe o no está visible en la tienda
	}
	return nil
}

func (s *Service) Quitar(ctx context.Context, clienteID, productoID int64) error {
	return s.q.QuitarItemCarrito(ctx, db.QuitarItemCarritoParams{ClienteID: clienteID, ProductoID: productoID})
}

func (s *Service) Vaciar(ctx context.Context, clienteID int64) error {
	return s.q.VaciarCarrito(ctx, clienteID)
}

type ItemFusion struct {
	ProductoID int64
	Cantidad   int32
}

// Fusionar suma el carrito del navegador al de la cuenta. Los productos que ya
// no están visibles, o que no caben, se ignoran sin error: la ferretería no
// puede hacer nada con ellos y el resto de su carrito no se debe perder.
func (s *Service) Fusionar(ctx context.Context, clienteID int64, items []ItemFusion) error {
	if len(items) > ItemsMaximo {
		return validacion.Nuevof("items", "Máximo %d productos", ItemsMaximo)
	}
	for _, it := range items {
		if it.ProductoID <= 0 {
			return validacion.Nuevo("items", "Hay un producto inválido")
		}
		if err := validarCantidad(it.Cantidad); err != nil {
			return err
		}
	}
	return database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		ids, err := q.ProductosEnCarrito(ctx, clienteID)
		if err != nil {
			return err
		}
		enCarrito := make(map[int64]bool, len(ids))
		for _, id := range ids {
			enCarrito[id] = true
		}
		for _, it := range items {
			if !enCarrito[it.ProductoID] && len(enCarrito) >= ItemsMaximo {
				continue
			}
			n, err := q.SumarItemCarrito(ctx, db.SumarItemCarritoParams{
				ClienteID: clienteID, ProductoID: it.ProductoID, Cantidad: it.Cantidad, Maximo: CantidadMaxima,
			})
			if err != nil {
				return err
			}
			if n > 0 {
				enCarrito[it.ProductoID] = true
			}
		}
		return nil
	})
}
