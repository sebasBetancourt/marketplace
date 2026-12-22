// Package stock registra movimientos de inventario a mano: entradas, conteos,
// pérdidas, devoluciones y salidas de pedido. El pedido no descuenta solo.
package stock

import (
	"context"
	"errors"
	"fmt"
	"io"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/csvx"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
	"github.com/sebasBetancourt/marketplace/api/internal/sucursales"
)

const (
	maxNota     = 500
	maxStock    = 1_000_000_000
	maxFilasCSV = 2000
)

type Tipo string

const (
	TipoEntrada      Tipo = "entrada"
	TipoConteo       Tipo = "conteo"
	TipoPerdida      Tipo = "perdida"
	TipoDevolucion   Tipo = "devolucion"
	TipoSalidaPedido Tipo = "salida_pedido"
)

func (t Tipo) Valid() bool {
	switch t {
	case TipoEntrada, TipoConteo, TipoPerdida, TipoDevolucion, TipoSalidaPedido:
		return true
	}
	return false
}

type Estado string

const (
	EstadoAgotado Estado = "agotado"
	EstadoBajo    Estado = "bajo"
	EstadoOK      Estado = "ok"
)

var (
	errNoEncontrado  = auth.ErrNoEncontrado
	ErrSoloProveedor = errors.New("solo la distribuidora registra movimientos")
	ErrYaRegistrado  = errors.New("ya se registró la salida de este pedido")
)

type ErrStockInsuficiente struct{ Hay int32 }

func (e ErrStockInsuficiente) Error() string {
	return fmt.Sprintf("Solo hay %d", e.Hay)
}

type Service struct {
	pool  *pgxpool.Pool
	q     *db.Queries
	audit *auditoria.Registrador
}

func NuevoService(pool *pgxpool.Pool, audit *auditoria.Registrador) *Service {
	return &Service{pool: pool, q: db.New(pool), audit: audit}
}

type FilaInventario struct {
	ID              int64
	ProveedorID     int64
	ProveedorNombre string
	SucursalID      int64
	SucursalNombre  string
	SKU             string
	Nombre          string
	UnidadVenta     string
	Stock           int32
	StockMinimo     int32
	CostoPromedio   *int64
	Valor           int64
	Estado          Estado
}

type Resumen struct {
	Productos int64
	Bajos     int64
	Agotados  int64
	Valor     int64
}

type FiltroInventario struct {
	ProveedorID *int64
	SucursalID  *int64 // la elegida en el selector del panel
	Estado      *Estado
	Busqueda    string
	Limite      int32
	Desde       int32
}

func (s *Service) Listar(ctx context.Context, actor auth.Sesion, f FiltroInventario) ([]FilaInventario, int64, Resumen, error) {
	alcance, err := alcanceProveedor(actor, f.ProveedorID)
	if err != nil {
		return nil, 0, Resumen{}, err
	}
	sucursales, err := actor.SucursalesVisibles(f.SucursalID)
	if err != nil {
		return []FilaInventario{}, 0, Resumen{}, nil
	}
	texto, err := validacion.Texto("q", f.Busqueda, 100, false)
	if err != nil {
		return nil, 0, Resumen{}, err
	}
	busqueda := pgtype.Text{String: validacion.EscaparLike(texto), Valid: texto != ""}
	estado := pgtype.Text{}
	if f.Estado != nil {
		estado = pgtype.Text{String: string(*f.Estado), Valid: true}
	}

	filas, err := s.q.ListarInventario(ctx, db.ListarInventarioParams{
		ProveedorID: pgInt8(alcance), SucursalIds: sucursales, Estado: estado, Busqueda: busqueda,
		Limite: f.Limite, Desplazamiento: f.Desde,
	})
	if err != nil {
		return nil, 0, Resumen{}, err
	}
	total, err := s.q.ContarInventario(ctx, db.ContarInventarioParams{
		ProveedorID: pgInt8(alcance), SucursalIds: sucursales, Estado: estado, Busqueda: busqueda,
	})
	if err != nil {
		return nil, 0, Resumen{}, err
	}
	r, err := s.q.ResumenInventario(ctx, db.ResumenInventarioParams{ProveedorID: pgInt8(alcance), SucursalIds: sucursales})
	if err != nil {
		return nil, 0, Resumen{}, err
	}

	out := make([]FilaInventario, len(filas))
	for i, x := range filas {
		out[i] = FilaInventario{
			ID: x.ID, ProveedorID: x.ProveedorID, ProveedorNombre: x.ProveedorNombre,
			SucursalID: x.SucursalID, SucursalNombre: x.SucursalNombre,
			SKU: x.Sku, Nombre: x.Nombre, UnidadVenta: x.UnidadVenta,
			Stock: x.Stock, StockMinimo: x.StockMinimo, CostoPromedio: ptrInt8(x.CostoPromedio),
			Valor: x.Valor, Estado: Estado(x.Estado),
		}
	}
	return out, total, Resumen{Productos: r.Productos, Bajos: r.Bajos, Agotados: r.Agotados, Valor: r.Valor}, nil
}

type Movimiento struct {
	ID              int64
	ProductoID      int64
	SKU             string
	ProductoNombre  string
	ProveedorID     int64
	ProveedorNombre string
	SucursalNombre  string
	Cantidad        int32
	Motivo          db.MotivoMovimientoStock
	SubpedidoID     *int64
	CostoUnitario   *int64
	StockResultante int32
	Nota            *string
	CreadoEn        time.Time
	UsuarioNombre   string
}

type FiltroMovimientos struct {
	ProveedorID *int64
	SucursalID  *int64
	ProductoID  *int64
	Motivo      *db.MotivoMovimientoStock
	Desde       *time.Time
	Hasta       *time.Time
	Limite      int32
	DesdeOff    int32
}

func (s *Service) ListarMovimientos(ctx context.Context, actor auth.Sesion, f FiltroMovimientos) ([]Movimiento, int64, error) {
	alcance, err := alcanceProveedor(actor, f.ProveedorID)
	if err != nil {
		return nil, 0, err
	}
	sucursales, err := actor.SucursalesVisibles(f.SucursalID)
	if err != nil {
		return []Movimiento{}, 0, nil
	}
	filas, err := s.q.ListarMovimientosStock(ctx, db.ListarMovimientosStockParams{
		ProveedorID: pgInt8(alcance), SucursalIds: sucursales, ProductoID: pgInt8(f.ProductoID),
		Motivo: motivoNarg(f.Motivo), Desde: ts(f.Desde), Hasta: ts(f.Hasta),
		Limite: f.Limite, Desplazamiento: f.DesdeOff,
	})
	if err != nil {
		return nil, 0, err
	}
	total, err := s.q.ContarMovimientosStock(ctx, db.ContarMovimientosStockParams{
		ProveedorID: pgInt8(alcance), SucursalIds: sucursales, ProductoID: pgInt8(f.ProductoID),
		Motivo: motivoNarg(f.Motivo), Desde: ts(f.Desde), Hasta: ts(f.Hasta),
	})
	if err != nil {
		return nil, 0, err
	}
	out := make([]Movimiento, len(filas))
	for i, x := range filas {
		out[i] = Movimiento{
			ID: x.ID, ProductoID: x.ProductoID, SKU: x.Sku, ProductoNombre: x.ProductoNombre,
			ProveedorID: x.ProveedorID, ProveedorNombre: x.ProveedorNombre, SucursalNombre: x.SucursalNombre,
			Cantidad: x.Cantidad, Motivo: x.Motivo, SubpedidoID: ptrInt8(x.PedidoProveedorID),
			CostoUnitario: ptrInt8(x.CostoUnitario), StockResultante: x.StockResultante,
			Nota: ptrTexto(x.Nota), CreadoEn: x.CreadoEn.Time, UsuarioNombre: x.UsuarioNombre,
		}
	}
	return out, total, nil
}

type Entrada struct {
	ProductoID  int64
	Tipo        Tipo
	Cantidad    int32
	Costo       *int64
	Nota        string
	SubpedidoID *int64
}

func (s *Service) Registrar(ctx context.Context, actor auth.Sesion, in Entrada, m auth.Meta) (Movimiento, error) {
	if err := exigirAjuste(actor); err != nil {
		return Movimiento{}, err
	}
	var mov Movimiento
	err := database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		var err error
		mov, err = aplicarUno(ctx, q, actor, in)
		if err != nil {
			return err
		}
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &actor.UsuarioID, ProveedorID: actor.ProveedorID,
			Accion: auditoria.StockMovimiento, Entidad: "producto", EntidadID: &in.ProductoID,
			IP: m.IP, UserAgent: m.UserAgent,
			Datos: map[string]any{"tipo": in.Tipo, "cantidad": in.Cantidad, "delta": mov.Cantidad},
		})
		return nil
	})
	return mov, err
}

func (s *Service) RegistrarLote(ctx context.Context, actor auth.Sesion, items []Entrada, m auth.Meta) ([]Movimiento, error) {
	if err := exigirAjuste(actor); err != nil {
		return nil, err
	}
	if len(items) == 0 {
		return nil, validacion.Nuevo("items", "No hay movimientos para registrar")
	}
	if len(items) > 400 {
		return nil, validacion.Nuevo("items", "Demasiados movimientos a la vez")
	}
	// Mismo orden de ids para que dos lotes concurrentes no se traben.
	orden := append([]Entrada(nil), items...)
	sort.SliceStable(orden, func(i, j int) bool { return orden[i].ProductoID < orden[j].ProductoID })

	var out []Movimiento
	err := database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		var subID *int64
		for _, in := range orden {
			if in.Tipo == TipoSalidaPedido && in.SubpedidoID != nil {
				subID = in.SubpedidoID
				break
			}
		}
		if subID != nil {
			ya, err := q.HaySalidaDeSubpedido(ctx, pgtype.Int8{Int64: *subID, Valid: true})
			if err != nil {
				return err
			}
			if ya {
				return ErrYaRegistrado
			}
		}
		out = make([]Movimiento, 0, len(orden))
		for _, in := range orden {
			mov, err := aplicarUno(ctx, q, actor, in)
			if err != nil {
				return err
			}
			out = append(out, mov)
		}
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &actor.UsuarioID, ProveedorID: actor.ProveedorID,
			Accion: auditoria.StockMovimiento, Entidad: "lote",
			IP: m.IP, UserAgent: m.UserAgent, Datos: map[string]any{"n": len(orden)},
		})
		return nil
	})
	return out, err
}

func aplicarUno(ctx context.Context, q *db.Queries, actor auth.Sesion, in Entrada) (Movimiento, error) {
	if !in.Tipo.Valid() {
		return Movimiento{}, validacion.Nuevo("tipo", "Tipo de movimiento inválido")
	}
	if in.Cantidad < 0 || in.Cantidad > maxStock {
		return Movimiento{}, validacion.Nuevo("cantidad", "Cantidad inválida")
	}
	nota, err := validacion.Texto("nota", in.Nota, maxNota, false)
	if err != nil {
		return Movimiento{}, err
	}
	if in.Costo != nil && *in.Costo < 0 {
		return Movimiento{}, validacion.Nuevo("costo_unitario", "El costo no puede ser negativo")
	}

	p, err := q.ProductoParaMovimiento(ctx, db.ProductoParaMovimientoParams{
		ID: in.ProductoID, ProveedorID: pgInt8(actor.ProveedorID),
	})
	if database.NoEncontrado(err) {
		return Movimiento{}, errNoEncontrado
	}
	if err != nil {
		return Movimiento{}, err
	}
	// Un producto de una sucursal que el usuario no ve, no existe para él.
	if _, err := actor.SucursalesVisibles(&p.SucursalID); err != nil {
		return Movimiento{}, errNoEncontrado
	}

	var delta int32
	var motivo db.MotivoMovimientoStock
	costo := pgtype.Int8{}
	prom := p.CostoPromedio

	switch in.Tipo {
	case TipoEntrada:
		if in.Cantidad == 0 {
			return Movimiento{}, validacion.Nuevo("cantidad", "Indica cuántas unidades entran")
		}
		delta, motivo = in.Cantidad, db.MotivoMovimientoStockIngreso
		if in.Costo != nil {
			prom = pgtype.Int8{Int64: PromedioPonderado(p.Stock, ptrInt8(p.CostoPromedio), in.Cantidad, *in.Costo), Valid: true}
			costo = pgtype.Int8{Int64: *in.Costo, Valid: true}
		}
	case TipoConteo:
		delta = in.Cantidad - p.Stock
		if delta == 0 {
			return Movimiento{}, validacion.Nuevo("cantidad", "El conteo es igual al stock actual")
		}
		motivo = db.MotivoMovimientoStockAjuste
	case TipoPerdida:
		if in.Cantidad == 0 {
			return Movimiento{}, validacion.Nuevo("cantidad", "Indica cuántas unidades salen")
		}
		delta, motivo = -in.Cantidad, db.MotivoMovimientoStockPerdida
	case TipoDevolucion:
		if in.Cantidad == 0 {
			return Movimiento{}, validacion.Nuevo("cantidad", "Indica cuántas unidades devuelven")
		}
		delta, motivo = in.Cantidad, db.MotivoMovimientoStockDevolucion
	case TipoSalidaPedido:
		if in.Cantidad == 0 {
			return Movimiento{}, validacion.Nuevo("cantidad", "Indica cuántas unidades salen")
		}
		if in.SubpedidoID == nil {
			return Movimiento{}, validacion.Nuevo("subpedido_id", "La salida por pedido necesita el subpedido")
		}
		sub, err := q.SubpedidoParaStock(ctx, db.SubpedidoParaStockParams{
			ID: *in.SubpedidoID, ProveedorID: pgInt8(actor.ProveedorID),
		})
		if database.NoEncontrado(err) {
			return Movimiento{}, errNoEncontrado
		}
		if err != nil {
			return Movimiento{}, err
		}
		if sub.ProveedorID != p.ProveedorID || sub.SucursalID != p.SucursalID {
			return Movimiento{}, errNoEncontrado
		}
		delta, motivo = -in.Cantidad, db.MotivoMovimientoStockSalidaPedido
	}

	nuevo := p.Stock + delta
	if nuevo < 0 {
		return Movimiento{}, ErrStockInsuficiente{Hay: p.Stock}
	}

	if err := q.ActualizarStockProducto(ctx, db.ActualizarStockProductoParams{
		ID: p.ID, Stock: nuevo, CostoPromedio: prom,
	}); err != nil {
		return Movimiento{}, err
	}
	id, err := q.InsertarMovimientoStock(ctx, db.InsertarMovimientoStockParams{
		ProductoID: p.ID, Cantidad: delta, Motivo: motivo,
		PedidoProveedorID: pgInt8(in.SubpedidoID), UsuarioID: actor.UsuarioID,
		Nota: texto(nota), CostoUnitario: costo, StockResultante: nuevo,
	})
	if err != nil {
		return Movimiento{}, err
	}
	return Movimiento{
		ID: id, ProductoID: p.ID, SKU: p.Sku, ProductoNombre: p.Nombre, ProveedorID: p.ProveedorID,
		Cantidad: delta, Motivo: motivo, SubpedidoID: in.SubpedidoID,
		CostoUnitario: ptrInt8(costo), StockResultante: nuevo, Nota: ptrString(nota),
		CreadoEn: time.Now(),
	}, nil
}

// PromedioPonderado: el costo promedio después de una entrada con costo (la usan también las compras).
func PromedioPonderado(stock int32, prom *int64, cant int32, costo int64) int64 {
	if stock <= 0 || prom == nil {
		return costo
	}
	return (int64(stock)*(*prom) + int64(cant)*costo) / int64(stock+cant)
}

type LineaPropuesta struct {
	ProductoID int64  `json:"producto_id"`
	SKU        string `json:"sku"`
	Nombre     string `json:"nombre"`
	Cantidad   int32  `json:"cantidad"`
	Stock      int32  `json:"stock"`
}

type Propuesta struct {
	SubpedidoID  int64            `json:"subpedido_id"`
	YaRegistrada bool             `json:"ya_registrada"`
	Items        []LineaPropuesta `json:"items"`
}

func (s *Service) PropuestaDePedido(ctx context.Context, actor auth.Sesion, subpedidoID int64) (Propuesta, error) {
	alcance := actor.ProveedorID
	if actor.Rol == db.RolUsuarioSuperadmin {
		alcance = nil
	}
	sub, err := s.q.SubpedidoParaStock(ctx, db.SubpedidoParaStockParams{
		ID: subpedidoID, ProveedorID: pgInt8(alcance),
	})
	if database.NoEncontrado(err) {
		return Propuesta{}, errNoEncontrado
	}
	if err != nil {
		return Propuesta{}, err
	}
	if _, err := actor.SucursalesVisibles(&sub.SucursalID); err != nil {
		return Propuesta{}, errNoEncontrado
	}
	ya, err := s.q.HaySalidaDeSubpedido(ctx, pgtype.Int8{Int64: sub.ID, Valid: true})
	if err != nil {
		return Propuesta{}, err
	}
	dets, err := s.q.DetalleSubpedidoParaStock(ctx, sub.ID)
	if err != nil {
		return Propuesta{}, err
	}
	items := make([]LineaPropuesta, len(dets))
	for i, d := range dets {
		items[i] = LineaPropuesta{ProductoID: d.ProductoID, SKU: d.Sku, Nombre: d.Nombre, Cantidad: d.Cantidad, Stock: d.Stock}
	}
	return Propuesta{SubpedidoID: sub.ID, YaRegistrada: ya, Items: items}, nil
}

func (s *Service) FijarMinimo(ctx context.Context, actor auth.Sesion, productoID int64, minimo int32) error {
	if err := exigirAjuste(actor); err != nil {
		return err
	}
	if minimo < 0 || minimo > maxStock {
		return validacion.Nuevo("stock_minimo", "El mínimo no puede ser negativo")
	}
	sucursales, err := actor.SucursalesVisibles(nil)
	if err != nil {
		return err
	}
	n, err := s.q.FijarStockMinimo(ctx, db.FijarStockMinimoParams{
		ID: productoID, StockMinimo: minimo, ProveedorID: pgInt8(actor.ProveedorID), SucursalIds: sucursales,
	})
	if err != nil {
		return err
	}
	if n == 0 {
		return errNoEncontrado
	}
	return nil
}

type FilaImportacion struct {
	Fila          int     `json:"fila"`
	SKU           string  `json:"sku"`
	Tipo          string  `json:"tipo"`
	Cantidad      int32   `json:"cantidad"`
	StockActual   *int32  `json:"stock_actual"`
	StockNuevo    *int32  `json:"stock_nuevo"`
	Delta         *int32  `json:"delta"`
	CostoUnitario *int64  `json:"costo_unitario"`
	Error         *string `json:"error"`
}

type VistaImportacion struct {
	Filas []FilaImportacion `json:"filas"`
}

func (s *Service) Importar(ctx context.Context, actor auth.Sesion, sucursalID *int64, r io.Reader, aplicar bool, m auth.Meta) (VistaImportacion, error) {
	if err := exigirAjuste(actor); err != nil {
		return VistaImportacion{}, err
	}
	// Los SKU se buscan en una sola sucursal: la elegida en el panel o la principal.
	sucursal, err := sucursales.Resolver(ctx, s.q, actor, sucursalID)
	if err != nil {
		return VistaImportacion{}, err
	}
	t, err := csvx.Leer(r, maxFilasCSV)
	if err != nil {
		return VistaImportacion{}, err
	}
	if !t.Tiene("sku") || !t.Tiene("cantidad") || !t.Tiene("tipo") {
		return VistaImportacion{}, validacion.Nuevo("csv", "Faltan las columnas sku, cantidad y tipo")
	}

	var vista []FilaImportacion

	for n, rec := range t.Filas {
		f := FilaImportacion{Fila: n + 2, SKU: t.Campo(rec, "sku"), Tipo: strings.ToLower(t.Campo(rec, "tipo"))}
		if f.SKU == "" && t.Campo(rec, "cantidad") == "" {
			continue
		}
		if f.SKU == "" {
			msg := "Falta el SKU"
			f.Error = &msg
			vista = append(vista, f)
			continue
		}
		cant, err := strconv.ParseInt(strings.ReplaceAll(t.Campo(rec, "cantidad"), ",", ""), 10, 32)
		if err != nil || cant < 0 {
			msg := "Cantidad inválida"
			f.Error = &msg
			vista = append(vista, f)
			continue
		}
		f.Cantidad = int32(cant)
		tipo := Tipo(f.Tipo)
		if tipo != TipoConteo && tipo != TipoEntrada {
			msg := "tipo debe ser conteo o entrada"
			f.Error = &msg
			vista = append(vista, f)
			continue
		}
		if v := t.Campo(rec, "costo_unitario"); v != "" {
			v = strings.ReplaceAll(strings.ReplaceAll(v, ".", ""), ",", "")
			n, err := strconv.ParseInt(v, 10, 64)
			if err != nil || n < 0 {
				msg := "Costo inválido"
				f.Error = &msg
				vista = append(vista, f)
				continue
			}
			f.CostoUnitario = &n
		}
		vista = append(vista, f)
	}

	if len(vista) == 0 {
		return VistaImportacion{}, validacion.Nuevo("csv", "El CSV no tiene filas")
	}

	rellenar := func(q *db.Queries) error {
		stockPorSKU := map[string]int32{}
		for i := range vista {
			if vista[i].Error != nil {
				continue
			}
			p, err := q.ProductoPorSKUParaMovimiento(ctx, db.ProductoPorSKUParaMovimientoParams{
				SucursalID: sucursal, Sku: vista[i].SKU,
			})
			if database.NoEncontrado(err) {
				msg := "SKU no encontrado en tu catálogo"
				vista[i].Error = &msg
				continue
			}
			if err != nil {
				return err
			}
			stock, seen := stockPorSKU[vista[i].SKU]
			if !seen {
				stock = p.Stock
			}
			tipo := Tipo(vista[i].Tipo)
			var nuevo, delta int32
			if tipo == TipoConteo {
				nuevo, delta = vista[i].Cantidad, vista[i].Cantidad-stock
			} else {
				nuevo, delta = stock+vista[i].Cantidad, vista[i].Cantidad
			}
			vista[i].StockActual, vista[i].StockNuevo, vista[i].Delta = &stock, &nuevo, &delta
			stockPorSKU[vista[i].SKU] = nuevo
		}
		return nil
	}

	if !aplicar {
		_ = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
			return rellenar(q)
		})
		return VistaImportacion{Filas: vista}, nil
	}

	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		if err := rellenar(q); err != nil {
			return err
		}
		for _, f := range vista {
			if f.Error != nil {
				return validacion.Nuevo("csv", "Hay filas con error; no se aplicó nada")
			}
		}
		for _, f := range vista {
			p, err := q.ProductoPorSKUParaMovimiento(ctx, db.ProductoPorSKUParaMovimientoParams{
				SucursalID: sucursal, Sku: f.SKU,
			})
			if err != nil {
				return err
			}
			if _, err := aplicarUno(ctx, q, actor, Entrada{
				ProductoID: p.ID, Tipo: Tipo(f.Tipo), Cantidad: f.Cantidad, Costo: f.CostoUnitario,
			}); err != nil {
				return err
			}
		}
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &actor.UsuarioID, ProveedorID: actor.ProveedorID,
			Accion: auditoria.StockMovimiento, Entidad: "importacion",
			IP: m.IP, UserAgent: m.UserAgent, Datos: map[string]any{"n": len(vista)},
		})
		return nil
	})
	if err != nil {
		return VistaImportacion{}, err
	}
	return VistaImportacion{Filas: vista}, nil
}

// exigirAjuste: mover stock es de un usuario de la cuenta (dueño o equipo con
// permiso, que ya validó la ruta). El superadmin solo consulta.
func exigirAjuste(actor auth.Sesion) error {
	if actor.ProveedorID == nil {
		return ErrSoloProveedor
	}
	return nil
}

func alcanceProveedor(actor auth.Sesion, filtro *int64) (*int64, error) {
	if actor.Rol == db.RolUsuarioSuperadmin {
		return filtro, nil
	}
	if actor.ProveedorID == nil {
		return nil, errNoEncontrado
	}
	return actor.ProveedorID, nil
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

func ptrString(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func texto(s string) pgtype.Text {
	return pgtype.Text{String: s, Valid: s != ""}
}

func ts(t *time.Time) pgtype.Timestamptz {
	if t == nil {
		return pgtype.Timestamptz{}
	}
	return pgtype.Timestamptz{Time: *t, Valid: true}
}

func motivoNarg(m *db.MotivoMovimientoStock) db.NullMotivoMovimientoStock {
	if m == nil {
		return db.NullMotivoMovimientoStock{}
	}
	return db.NullMotivoMovimientoStock{MotivoMovimientoStock: *m, Valid: true}
}
