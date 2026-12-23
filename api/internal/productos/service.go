// Package productos administra el catálogo de cada proveedor: crear, editar,
// activar o desactivar productos, y el bloqueo por parte del superadmin.
//
// Alcance: un proveedor ve y edita solo sus productos; lo que no es suyo
// responde "no encontrado". El superadmin ve todos y puede bloquear cualquiera
// (el proveedor no puede quitar el bloqueo). Los productos no se borran: los
// pedidos los referencian, así que se desactivan.
package productos

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sebasBetancourt/marketplace/api/internal/archivos"
	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/slug"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
	"github.com/sebasBetancourt/marketplace/api/internal/sucursales"
)

const (
	maxNombre      = 200
	maxSKU         = 60
	maxDescripcion = 5000
	maxMarca       = 100
	maxUnidad      = 30
	maxMotivo      = 300
	maxPrecio      = 1_000_000_000_000 // un billón de pesos: más que eso es un error de digitación
	maxStock       = 1_000_000_000
)

var (
	errNoEncontrado = auth.ErrNoEncontrado
	// ErrSoloProveedores: los productos los crea cada distribuidora desde su panel.
	ErrSoloProveedores = errors.New("solo las distribuidoras crean y editan productos")
	ivaValidos         = []int16{0, 5, 19}
)

type Estado string

const (
	EstadoActivo    Estado = "activo"
	EstadoInactivo  Estado = "inactivo"
	EstadoBloqueado Estado = "bloqueado"
)

type Service struct {
	pool  *pgxpool.Pool
	q     *db.Queries
	audit *auditoria.Registrador
	arch  *archivos.Almacen
}

func NuevoService(pool *pgxpool.Pool, audit *auditoria.Registrador, arch *archivos.Almacen) *Service {
	return &Service{pool: pool, q: db.New(pool), audit: audit, arch: arch}
}

// Producto es la vista del panel: incluye stock (el cliente nunca lo ve).
type Producto struct {
	ID              int64
	ProveedorID     int64
	ProveedorNombre string
	SucursalID      int64
	SucursalNombre  string
	CategoriaID     *int64
	CategoriaNombre *string
	SKU             string
	Nombre          string
	Slug            string
	Descripcion     *string
	Marca           *string
	UnidadVenta     string
	UnidadDian      string // código DIAN de la unidad (fase 6)
	Precio          *int64 // COP sin IVA; nil = sin precio (se negocia)
	IvaPct          int16
	Stock           int32
	StockMinimo     int32
	CostoPromedio   *int64
	Activo          bool
	Estado          Estado
	BloqueadoEn     *time.Time
	MotivoBloqueo   *string
	CreadoEn        *time.Time
	ActualizadoEn   time.Time
	Imagenes        []Imagen
}

// ---------------------------------------------------------------------------
// Consultas
// ---------------------------------------------------------------------------

type Filtro struct {
	ProveedorID *int64
	SucursalID  *int64 // la elegida en el selector del panel
	CategoriaID *int64
	Estado      *Estado
	Busqueda    string
	Stock       string // agotado | bajo | disponible
	Orden       string // recientes | nombre | precio_asc | precio_desc | stock_asc
	Limite      int32
	Desde       int32
}

var (
	ordenesProductos = []string{"", "recientes", "nombre", "precio_asc", "precio_desc", "stock_asc"}
	filtrosStock     = []string{"", "agotado", "bajo", "disponible"}
)

func (s *Service) Listar(ctx context.Context, actor auth.Sesion, f Filtro) ([]Producto, int64, error) {
	// Un usuario de una cuenta (dueño o equipo) solo ve su catálogo, diga lo
	// que diga el filtro, y dentro de él solo sus sucursales.
	if actor.ProveedorID != nil {
		f.ProveedorID = actor.ProveedorID
	} else if actor.Rol == db.RolUsuarioProveedor {
		return nil, 0, errNoEncontrado
	}
	sucursales, err := actor.SucursalesVisibles(f.SucursalID)
	if err != nil {
		return []Producto{}, 0, nil
	}
	texto, err := validacion.Texto("q", f.Busqueda, 100, false)
	if err != nil {
		return nil, 0, err
	}
	busqueda := pgtype.Text{String: validacion.EscaparLike(texto), Valid: texto != ""}
	estado := pgtype.Text{}
	if f.Estado != nil {
		estado = pgtype.Text{String: string(*f.Estado), Valid: true}
	}

	if !slices.Contains(ordenesProductos, f.Orden) {
		return nil, 0, validacion.Nuevo("orden", "Orden inválido")
	}
	if !slices.Contains(filtrosStock, f.Stock) {
		return nil, 0, validacion.Nuevo("stock", "Filtro de stock inválido")
	}
	stock := pgtype.Text{String: f.Stock, Valid: f.Stock != ""}

	filas, err := s.q.ListarProductos(ctx, db.ListarProductosParams{
		ProveedorID: pgInt8(f.ProveedorID), SucursalIds: sucursales, CategoriaID: pgInt8(f.CategoriaID),
		Estado: estado, Busqueda: busqueda, Stock: stock, Orden: f.Orden, Limite: f.Limite, Desplazamiento: f.Desde,
	})
	if err != nil {
		return nil, 0, err
	}
	total, err := s.q.ContarProductos(ctx, db.ContarProductosParams{
		ProveedorID: pgInt8(f.ProveedorID), SucursalIds: sucursales, CategoriaID: pgInt8(f.CategoriaID),
		Estado: estado, Busqueda: busqueda, Stock: stock,
	})
	if err != nil {
		return nil, 0, err
	}

	res := make([]Producto, len(filas))
	for i, f := range filas {
		res[i] = Producto{
			ID: f.ID, ProveedorID: f.ProveedorID, ProveedorNombre: f.ProveedorNombre,
			SucursalID: f.SucursalID, SucursalNombre: f.SucursalNombre,
			CategoriaID: ptrInt8(f.CategoriaID), CategoriaNombre: ptrTexto(f.CategoriaNombre),
			SKU: f.Sku, Nombre: f.Nombre, Marca: ptrTexto(f.Marca), UnidadVenta: f.UnidadVenta, UnidadDian: f.UnidadDian,
			Precio: ptrInt8(f.Precio), IvaPct: f.IvaPct, Stock: f.Stock, StockMinimo: f.StockMinimo,
			CostoPromedio: ptrInt8(f.CostoPromedio), Activo: f.Activo,
			BloqueadoEn: ptrTiempo(f.BloqueadoEn), MotivoBloqueo: ptrTexto(f.MotivoBloqueo),
			ActualizadoEn: f.ActualizadoEn.Time,
		}
		res[i].Estado = estadoDe(res[i].Activo, res[i].BloqueadoEn)
	}
	// Las fotos de la página, en una sola consulta (la lista muestra la primera).
	ids := make([]int64, len(res))
	for i := range res {
		ids[i] = res[i].ID
	}
	imgs, err := s.imagenesDe(ctx, ids...)
	if err != nil {
		return nil, 0, err
	}
	for i := range res {
		res[i].Imagenes = imgs[res[i].ID]
		if res[i].Imagenes == nil {
			res[i].Imagenes = []Imagen{}
		}
	}
	return res, total, nil
}

func (s *Service) Obtener(ctx context.Context, actor auth.Sesion, id int64) (Producto, error) {
	f, err := s.q.ObtenerProducto(ctx, id)
	if database.NoEncontrado(err) {
		return Producto{}, errNoEncontrado
	}
	if err != nil {
		return Producto{}, err
	}
	// Lo que no es suyo (otra cuenta u otra sucursal) responde "no encontrado",
	// para no revelar que existe.
	if actor.ProveedorID != nil && *actor.ProveedorID != f.ProveedorID {
		return Producto{}, errNoEncontrado
	}
	if actor.ProveedorID == nil && actor.Rol == db.RolUsuarioProveedor {
		return Producto{}, errNoEncontrado
	}
	if _, err := actor.SucursalesVisibles(&f.SucursalID); err != nil {
		return Producto{}, errNoEncontrado
	}
	p := Producto{
		ID: f.ID, ProveedorID: f.ProveedorID, ProveedorNombre: f.ProveedorNombre,
		SucursalID: f.SucursalID, SucursalNombre: f.SucursalNombre,
		CategoriaID: ptrInt8(f.CategoriaID), CategoriaNombre: ptrTexto(f.CategoriaNombre),
		SKU: f.Sku, Nombre: f.Nombre, Slug: f.Slug, Descripcion: ptrTexto(f.Descripcion), Marca: ptrTexto(f.Marca),
		UnidadVenta: f.UnidadVenta, UnidadDian: f.UnidadDian, Precio: ptrInt8(f.Precio), IvaPct: f.IvaPct, Stock: f.Stock,
		StockMinimo: f.StockMinimo, CostoPromedio: ptrInt8(f.CostoPromedio), Activo: f.Activo,
		BloqueadoEn: ptrTiempo(f.BloqueadoEn), MotivoBloqueo: ptrTexto(f.MotivoBloqueo),
		CreadoEn: ptrTiempo(f.CreadoEn), ActualizadoEn: f.ActualizadoEn.Time,
	}
	p.Estado = estadoDe(p.Activo, p.BloqueadoEn)
	imgs, err := s.imagenesDe(ctx, p.ID)
	if err != nil {
		return Producto{}, err
	}
	p.Imagenes = imgs[p.ID]
	if p.Imagenes == nil {
		p.Imagenes = []Imagen{}
	}
	return p, nil
}

// ---------------------------------------------------------------------------
// Cambios
// ---------------------------------------------------------------------------

// UnidadesDian: los códigos de unidad de medida de Factus (tabla unidades_dian, migración 00015).
var UnidadesDian = []string{"94", "BX", "CMT", "HUR", "KGM", "LBR", "LTR", "MLT", "MTK", "MTQ", "MTR", "NMP", "NPR", "DAY", "DZN", "GLL", "GRM", "WEE"}

// Datos son los campos que edita el proveedor.
type Datos struct {
	Nombre      string
	SKU         string
	Descripcion string
	Marca       string
	UnidadVenta string
	UnidadDian  string
	CategoriaID *int64
	Precio      *int64
	IvaPct      int16
	Activo      bool
}

// Crear agrega un producto al catálogo del proveedor de la sesión. El stock
// inicial queda registrado como un movimiento de ingreso.
func (s *Service) Crear(ctx context.Context, actor auth.Sesion, sucursalID *int64, d Datos, stockInicial int32, m auth.Meta) (Producto, error) {
	if actor.ProveedorID == nil {
		return Producto{}, ErrSoloProveedores
	}
	sucursal, err := sucursales.Resolver(ctx, s.q, actor, sucursalID)
	if err != nil {
		return Producto{}, err
	}
	limpio, err := validar(d)
	if err != nil {
		return Producto{}, err
	}
	if stockInicial < 0 || stockInicial > maxStock {
		return Producto{}, validacion.Nuevo("stock_inicial", "El stock inicial no puede ser negativo")
	}
	proveedorID := *actor.ProveedorID

	slugLibre, err := s.slugLibre(ctx, sucursal, limpio.Nombre)
	if err != nil {
		return Producto{}, err
	}

	var id int64
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		id, err = q.CrearProducto(ctx, db.CrearProductoParams{
			ProveedorID: proveedorID, SucursalID: sucursal, CategoriaID: pgInt8(limpio.CategoriaID), Sku: limpio.SKU,
			Nombre: limpio.Nombre, Slug: slugLibre, Descripcion: texto(limpio.Descripcion), Marca: texto(limpio.Marca),
			UnidadVenta: limpio.UnidadVenta, UnidadDian: limpio.UnidadDian, Precio: pgInt8(limpio.Precio), IvaPct: limpio.IvaPct,
			Stock: stockInicial, Activo: limpio.Activo,
		})
		if err != nil {
			return errorDeGuardado(err)
		}
		if stockInicial > 0 {
			err = q.RegistrarMovimientoStock(ctx, db.RegistrarMovimientoStockParams{
				ProductoID: id, Cantidad: stockInicial, Motivo: db.MotivoMovimientoStockIngreso,
				UsuarioID: actor.UsuarioID, Nota: texto("Stock inicial"), StockResultante: stockInicial,
			})
			if err != nil {
				return err
			}
		}
		s.audit.RegistrarCon(ctx, q, evento(actor, proveedorID, id, auditoria.ProductoCreado, m, nil))
		return nil
	})
	if err != nil {
		return Producto{}, err
	}
	return s.Obtener(ctx, actor, id)
}

// Editar cambia los datos del producto. El superadmin no edita productos
// ajenos: solo los bloquea o desbloquea.
func (s *Service) Editar(ctx context.Context, actor auth.Sesion, id int64, d Datos, m auth.Meta) (Producto, error) {
	p, err := s.Obtener(ctx, actor, id)
	if err != nil {
		return Producto{}, err
	}
	if actor.ProveedorID == nil {
		return Producto{}, ErrSoloProveedores
	}
	// Sin unidad DIAN (por ejemplo, una importación sin esa columna) se conserva la que tenía.
	if d.UnidadDian == "" {
		d.UnidadDian = p.UnidadDian
	}
	limpio, err := validar(d)
	if err != nil {
		return Producto{}, err
	}

	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		err := q.ActualizarProducto(ctx, db.ActualizarProductoParams{
			ID: p.ID, CategoriaID: pgInt8(limpio.CategoriaID), Sku: limpio.SKU, Nombre: limpio.Nombre,
			Descripcion: texto(limpio.Descripcion), Marca: texto(limpio.Marca), UnidadVenta: limpio.UnidadVenta, UnidadDian: limpio.UnidadDian,
			Precio: pgInt8(limpio.Precio), IvaPct: limpio.IvaPct, Activo: limpio.Activo,
		})
		if err != nil {
			return errorDeGuardado(err)
		}
		s.audit.RegistrarCon(ctx, q, evento(actor, p.ProveedorID, p.ID, auditoria.ProductoEditado, m, cambios(p, limpio)))
		return nil
	})
	if err != nil {
		return Producto{}, err
	}
	return s.Obtener(ctx, actor, id)
}

// Bloquear saca el producto de la tienda aunque el proveedor lo tenga activo.
// Requiere el permiso productos:bloquear (solo superadmin).
func (s *Service) Bloquear(ctx context.Context, actor auth.Sesion, id int64, motivo string, m auth.Meta) (Producto, error) {
	p, err := s.Obtener(ctx, actor, id)
	if err != nil {
		return Producto{}, err
	}
	motivo, err = validacion.Texto("motivo", motivo, maxMotivo, true)
	if err != nil {
		return Producto{}, err
	}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		if err := q.BloquearProducto(ctx, db.BloquearProductoParams{
			ID: p.ID, BloqueadoPor: pgInt8(&actor.UsuarioID), Motivo: texto(motivo),
		}); err != nil {
			return err
		}
		s.audit.RegistrarCon(ctx, q, evento(actor, p.ProveedorID, p.ID, auditoria.ProductoBloqueado, m, map[string]any{"motivo": motivo}))
		return nil
	})
	if err != nil {
		return Producto{}, err
	}
	return s.Obtener(ctx, actor, id)
}

func (s *Service) Desbloquear(ctx context.Context, actor auth.Sesion, id int64, m auth.Meta) (Producto, error) {
	p, err := s.Obtener(ctx, actor, id)
	if err != nil {
		return Producto{}, err
	}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		if err := q.DesbloquearProducto(ctx, p.ID); err != nil {
			return err
		}
		s.audit.RegistrarCon(ctx, q, evento(actor, p.ProveedorID, p.ID, auditoria.ProductoDesbloqueado, m, nil))
		return nil
	})
	if err != nil {
		return Producto{}, err
	}
	return s.Obtener(ctx, actor, id)
}

// ---------------------------------------------------------------------------
// Reglas
// ---------------------------------------------------------------------------

func validar(d Datos) (Datos, error) {
	var err error
	if d.Nombre, err = validacion.Texto("nombre", d.Nombre, maxNombre, true); err != nil {
		return d, err
	}
	if d.SKU, err = validacion.Texto("sku", d.SKU, maxSKU, true); err != nil {
		return d, err
	}
	if d.Descripcion, err = validacion.Texto("descripcion", d.Descripcion, maxDescripcion, false); err != nil {
		return d, err
	}
	if d.Marca, err = validacion.Texto("marca", d.Marca, maxMarca, false); err != nil {
		return d, err
	}
	if d.UnidadVenta, err = validacion.Texto("unidad_venta", d.UnidadVenta, maxUnidad, false); err != nil {
		return d, err
	}
	if d.UnidadVenta == "" {
		d.UnidadVenta = "unidad"
	}
	d.UnidadVenta = strings.ToLower(d.UnidadVenta)
	if d.UnidadDian == "" {
		d.UnidadDian = "94"
	}
	if !slices.Contains(UnidadesDian, d.UnidadDian) {
		return d, validacion.Nuevo("unidad_dian", "Elige la unidad de la DIAN")
	}
	if d.Precio != nil && (*d.Precio < 0 || *d.Precio > maxPrecio) {
		return d, validacion.Nuevo("precio", "Revisa el precio")
	}
	valido := false
	for _, v := range ivaValidos {
		valido = valido || d.IvaPct == v
	}
	if !valido {
		return d, validacion.Nuevo("iva_pct", "El IVA debe ser 0 %, 5 % o 19 %")
	}
	return d, nil
}

// slugLibre arma la parte final de la URL pública del producto
// (/productos/<proveedor>/<producto>); si se repite en el mismo proveedor,
// le agrega un número.
func (s *Service) slugLibre(ctx context.Context, sucursalID int64, nombre string) (string, error) {
	base := slug.Desde(nombre)
	if base == "" {
		base = "producto"
	}
	for i := 1; i <= 100; i++ {
		candidato := base
		if i > 1 {
			candidato = fmt.Sprintf("%s-%d", base, i)
		}
		existe, err := s.q.ExisteSlugProducto(ctx, db.ExisteSlugProductoParams{SucursalID: sucursalID, Slug: candidato})
		if err != nil {
			return "", err
		}
		if !existe {
			return candidato, nil
		}
	}
	return "", validacion.Nuevo("nombre", "Ya tienes muchos productos con ese nombre. Agrégale la medida o la marca")
}

func errorDeGuardado(err error) error {
	if r, ok := database.ViolacionUnica(err); ok && strings.Contains(r, "sku") {
		return validacion.Nuevo("sku", "Ya tienes un producto con ese SKU")
	}
	if r, ok := database.ViolacionForanea(err); ok && strings.Contains(r, "categoria") {
		return validacion.Nuevo("categoria_id", "La categoría no existe")
	}
	return err
}

func estadoDe(activo bool, bloqueadoEn *time.Time) Estado {
	switch {
	case bloqueadoEn != nil:
		return EstadoBloqueado
	case activo:
		return EstadoActivo
	default:
		return EstadoInactivo
	}
}

// cambios resume en la auditoría qué campos se modificaron (sin descripciones largas).
func cambios(antes Producto, d Datos) map[string]any {
	c := map[string]any{}
	if antes.Nombre != d.Nombre {
		c["nombre"] = d.Nombre
	}
	if antes.SKU != d.SKU {
		c["sku"] = d.SKU
	}
	if !igualInt64(antes.Precio, d.Precio) {
		c["precio_antes"], c["precio"] = antes.Precio, d.Precio
	}
	if antes.IvaPct != d.IvaPct {
		c["iva_pct"] = d.IvaPct
	}
	if antes.Activo != d.Activo {
		c["activo"] = d.Activo
	}
	return c
}

func evento(actor auth.Sesion, proveedorID, productoID int64, accion string, m auth.Meta, datos map[string]any) auditoria.Evento {
	return auditoria.Evento{
		UsuarioID: &actor.UsuarioID, ProveedorID: &proveedorID, Accion: accion,
		Entidad: "producto", EntidadID: &productoID, IP: m.IP, UserAgent: m.UserAgent, Datos: datos,
	}
}

func igualInt64(a, b *int64) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

func pgInt8(v *int64) pgtype.Int8 {
	if v == nil {
		return pgtype.Int8{}
	}
	return pgtype.Int8{Int64: *v, Valid: true}
}

func ptrInt8(v pgtype.Int8) *int64 {
	if !v.Valid {
		return nil
	}
	return &v.Int64
}

func ptrTexto(v pgtype.Text) *string {
	if !v.Valid {
		return nil
	}
	return &v.String
}

func ptrTiempo(v pgtype.Timestamptz) *time.Time {
	if !v.Valid {
		return nil
	}
	return &v.Time
}

func texto(s string) pgtype.Text {
	return pgtype.Text{String: s, Valid: s != ""}
}
