// Package catalogo expone el catálogo público de la tienda: productos activos,
// no bloqueados y de distribuidoras no suspendidas. Nunca devuelve el stock.
//
// El precio depende de quién mira (visibilidad de cada distribuidora):
//   - publico: lo ve cualquiera.
//   - registrados: solo quien tiene sesión.
//   - oculto: nadie; se negocia.
//
// Por eso la lista y la ficha responden SIEMPRE la vista anónima (iguales para
// todos, se pueden cachear) y los precios con sesión se piden aparte en
// Precios, que no se cachea. Así un precio "solo registrados" nunca queda en
// una caché que vea un visitante.
package catalogo

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/bonos"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

type EstadoPrecio string

const (
	PrecioVisible        EstadoPrecio = "visible"
	PrecioRequiereSesion EstadoPrecio = "requiere_sesion"
	PrecioANegociar      EstadoPrecio = "a_negociar"
)

type Orden string

const (
	OrdenRelevancia Orden = "relevancia"
	OrdenRecientes  Orden = "recientes"
	OrdenNombre     Orden = "nombre"
)

type Service struct {
	q *db.Queries
}

func NuevoService(pool *pgxpool.Pool) *Service {
	return &Service{q: db.New(pool)}
}

type Precio struct {
	Estado      EstadoPrecio
	Valor       *int64 // sin IVA
	IvaPct      int16
	ValorConIva *int64
}

type Referencia struct {
	Slug   string
	Nombre string
	Ciudad string
}

// Bloqueo: una sucursal que tiene bloqueada a la ferretería para pedidos nuevos
// (docs/plan-fase2-clientes.md, D5). La ferretería ve el motivo y el WhatsApp
// para comunicarse; no ve quién la bloqueó.
type Bloqueo struct {
	ProveedorSlug string  `json:"proveedor_slug"` // la sucursal (el vendedor en la tienda)
	Proveedor     string  `json:"proveedor"`
	Motivo        string  `json:"motivo"`
	WhatsApp      *string `json:"whatsapp"`
}

// NuevoBloqueo arma el bloqueo desde las columnas de la sucursal y el vínculo.
func NuevoBloqueo(slug, nombre string, whatsapp, motivo pgtype.Text) Bloqueo {
	return Bloqueo{ProveedorSlug: slug, Proveedor: nombre, Motivo: motivo.String, WhatsApp: PtrTexto(whatsapp)}
}

type Producto struct {
	ID          int64
	Slug        string
	SKU         string
	Nombre      string
	Descripcion *string // solo en la ficha
	Marca       *string
	UnidadVenta string
	Categoria   *Referencia
	Proveedor   Referencia
	Precio      Precio
	ImagenURL   *string  // miniatura: la primera foto
	Imagenes    []string // ficha: todas, en orden
	// Escalones de bono vigentes hoy ("desde N und., X %"). Vacío si no tiene.
	Bono []bonos.Escalon
}

// ponerBonos agrega los escalones de bono a cada producto. Las reglas son
// promociones públicas, así que van también en la vista anónima.
func (s *Service) ponerBonos(ctx context.Context, ps []Producto) error {
	ids := make([]int64, len(ps))
	for i, p := range ps {
		ids[i] = p.ID
	}
	esc, err := bonos.EscalonesDe(ctx, s.q, ids)
	if err != nil {
		return err
	}
	for i := range ps {
		ps[i].Bono = esc[ps[i].ID]
	}
	return nil
}

// ConBono: productos con bono vigente hoy, para la fila de la portada.
func (s *Service) ConBono(ctx context.Context, limite int32) ([]Producto, error) {
	ids, err := s.q.ProductosConBono(ctx, limite)
	if err != nil {
		return nil, err
	}
	if len(ids) == 0 {
		return []Producto{}, nil
	}
	return s.Items(ctx, ids, false)
}

// PrecioPara aplica la visibilidad de la distribuidora. conSesion indica si
// quien pregunta inició sesión en la tienda. Es la ÚNICA regla de precios:
// el carrito y los pedidos la reutilizan.
func PrecioPara(valor pgtype.Int8, ivaPct int16, vis db.VisibilidadPrecios, conSesion bool) Precio {
	p := Precio{IvaPct: ivaPct}
	switch {
	case !valor.Valid || vis == db.VisibilidadPreciosOculto:
		p.Estado = PrecioANegociar
	case vis == db.VisibilidadPreciosRegistrados && !conSesion:
		p.Estado = PrecioRequiereSesion
	default:
		p.Estado = PrecioVisible
		v := valor.Int64
		conIva := v + (v*int64(ivaPct)+50)/100 // redondeado al peso
		p.Valor, p.ValorConIva = &v, &conIva
	}
	return p
}

// ---------------------------------------------------------------------------
// Consultas
// ---------------------------------------------------------------------------

type Filtro struct {
	Busqueda      string
	CategoriaSlug string
	ProveedorSlug string
	Orden         Orden
	Limite        int32
	Desde         int32
}

// Listar devuelve la vista anónima (cacheable).
func (s *Service) Listar(ctx context.Context, f Filtro) ([]Producto, int64, error) {
	termino, err := validacion.Texto("q", f.Busqueda, 100, false)
	if err != nil {
		return nil, 0, err
	}
	catSlug, err := validacion.Texto("categoria", f.CategoriaSlug, 120, false)
	if err != nil {
		return nil, 0, err
	}
	provSlug, err := validacion.Texto("proveedor", f.ProveedorSlug, 120, false)
	if err != nil {
		return nil, 0, err
	}

	// Una categoría principal incluye sus subcategorías.
	var categoriaIDs []int64
	if catSlug != "" {
		cats, err := s.q.ListarCategorias(ctx)
		if err != nil {
			return nil, 0, err
		}
		for _, c := range cats {
			if c.Slug == catSlug {
				categoriaIDs = append(categoriaIDs, c.ID)
				for _, h := range cats {
					if h.PadreID.Valid && h.PadreID.Int64 == c.ID {
						categoriaIDs = append(categoriaIDs, h.ID)
					}
				}
			}
		}
		if len(categoriaIDs) == 0 {
			return []Producto{}, 0, nil // categoría inexistente o inactiva
		}
	}

	orden := f.Orden
	if orden == "" || (orden == OrdenRelevancia && termino == "") {
		if termino != "" {
			orden = OrdenRelevancia
		} else {
			orden = OrdenRecientes
		}
	}

	// Cada palabra se escapa para que %, _ y \ se busquen como texto literal.
	var palabras []string
	for w := range strings.FieldsSeq(termino) {
		palabras = append(palabras, validacion.EscaparLike(w))
	}
	proveedor := pgtype.Text{String: provSlug, Valid: provSlug != ""}

	filas, err := s.q.ListarCatalogo(ctx, db.ListarCatalogoParams{
		CategoriaIds: categoriaIDs, ProveedorSlug: proveedor, Palabras: palabras, Termino: termino,
		Orden: string(orden), Limite: f.Limite, Desplazamiento: f.Desde,
	})
	if err != nil {
		return nil, 0, err
	}
	total, err := s.q.ContarCatalogo(ctx, db.ContarCatalogoParams{
		CategoriaIds: categoriaIDs, ProveedorSlug: proveedor, Palabras: palabras, Termino: termino,
	})
	if err != nil {
		return nil, 0, err
	}

	res := make([]Producto, len(filas))
	for i, f := range filas {
		res[i] = Producto{
			ID: f.ID, Slug: f.Slug, SKU: f.Sku, Nombre: f.Nombre, Marca: PtrTexto(f.Marca), UnidadVenta: f.UnidadVenta,
			Categoria: Categoria(f.CategoriaSlug, f.CategoriaNombre),
			Proveedor: Referencia{Slug: f.ProveedorSlug, Nombre: f.ProveedorNombre, Ciudad: f.ProveedorCiudad},
			Precio:    PrecioPara(f.Precio, f.IvaPct, f.VisibilidadPrecios, false),
			ImagenURL: strOpcional(f.ImagenUrl),
		}
	}
	if err := s.ponerBonos(ctx, res); err != nil {
		return nil, 0, err
	}
	return res, total, nil
}

// Obtener devuelve la ficha en su vista anónima (cacheable).
func (s *Service) Obtener(ctx context.Context, proveedorSlug, productoSlug string) (Producto, error) {
	f, err := s.q.ObtenerProductoCatalogo(ctx, db.ObtenerProductoCatalogoParams{
		ProveedorSlug: proveedorSlug, ProductoSlug: productoSlug,
	})
	if database.NoEncontrado(err) {
		return Producto{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return Producto{}, err
	}
	p := Producto{
		ID: f.ID, Slug: f.Slug, SKU: f.Sku, Nombre: f.Nombre, Descripcion: PtrTexto(f.Descripcion),
		Marca: PtrTexto(f.Marca), UnidadVenta: f.UnidadVenta,
		Categoria: Categoria(f.CategoriaSlug, f.CategoriaNombre),
		Proveedor: Referencia{Slug: f.ProveedorSlug, Nombre: f.ProveedorNombre, Ciudad: f.ProveedorCiudad},
		Precio:    PrecioPara(f.Precio, f.IvaPct, f.VisibilidadPrecios, false),
		ImagenURL: strOpcional(f.ImagenUrl),
		Imagenes:  []string{},
	}
	imgs, err := s.q.ListarProductoImagenes(ctx, []int64{p.ID})
	if err != nil {
		return Producto{}, err
	}
	for _, img := range imgs {
		p.Imagenes = append(p.Imagenes, img.Url)
	}
	uno := []Producto{p}
	if err := s.ponerBonos(ctx, uno); err != nil {
		return Producto{}, err
	}
	return uno[0], nil
}

// Precios aplica la visibilidad según la sesión de quien pregunta. No se
// cachea. Los ids que no existen o no están visibles simplemente no vuelven.
func (s *Service) Precios(ctx context.Context, ids []int64, conSesion bool) (map[int64]Precio, error) {
	filas, err := s.q.PreciosCatalogo(ctx, ids)
	if err != nil {
		return nil, err
	}
	res := make(map[int64]Precio, len(filas))
	for _, f := range filas {
		res[f.ID] = PrecioPara(f.Precio, f.IvaPct, f.VisibilidadPrecios, conSesion)
	}
	return res, nil
}

// Items devuelve varios productos visibles con el precio según la sesión (el
// carrito del navegador). No se cachea. Respeta el orden de ids y omite los
// que no existen o no están visibles.
func (s *Service) Items(ctx context.Context, ids []int64, conSesion bool) ([]Producto, error) {
	filas, err := s.q.ItemsCatalogo(ctx, ids)
	if err != nil {
		return nil, err
	}
	porID := make(map[int64]Producto, len(filas))
	for _, f := range filas {
		porID[f.ID] = Producto{
			ID: f.ID, Slug: f.Slug, SKU: f.Sku, Nombre: f.Nombre, Marca: PtrTexto(f.Marca), UnidadVenta: f.UnidadVenta,
			Categoria: Categoria(f.CategoriaSlug, f.CategoriaNombre),
			Proveedor: Referencia{Slug: f.ProveedorSlug, Nombre: f.ProveedorNombre, Ciudad: f.ProveedorCiudad},
			Precio:    PrecioPara(f.Precio, f.IvaPct, f.VisibilidadPrecios, conSesion),
			ImagenURL: strOpcional(f.ImagenUrl),
		}
	}
	res := make([]Producto, 0, len(porID))
	for _, id := range ids {
		if p, ok := porID[id]; ok {
			res = append(res, p)
		}
	}
	if err := s.ponerBonos(ctx, res); err != nil {
		return nil, err
	}
	return res, nil
}

func (s *Service) Proveedor(ctx context.Context, slug string) (Referencia, error) {
	f, err := s.q.ObtenerProveedorCatalogo(ctx, slug)
	if database.NoEncontrado(err) {
		return Referencia{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return Referencia{}, err
	}
	return Referencia{Slug: f.Slug, Nombre: f.Nombre, Ciudad: f.Ciudad}, nil
}

// Categoria arma la referencia a la categoría (nil si no tiene o está inactiva).
func Categoria(slug, nombre pgtype.Text) *Referencia {
	if !slug.Valid {
		return nil
	}
	return &Referencia{Slug: slug.String, Nombre: nombre.String}
}

// PtrTexto convierte un texto opcional de la base de datos en *string.
func PtrTexto(v pgtype.Text) *string {
	if !v.Valid {
		return nil
	}
	return &v.String
}

func strOpcional(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}
