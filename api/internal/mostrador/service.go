// Package mostrador vende en el punto de la sucursal (docs/plan-fase5-mostrador-caja.md,
// paso 4): siempre de contado, sin bonos, con el precio de la sucursal (que el
// cajero puede negociar a la baja). Cada venta descuenta el stock, aunque el
// sistema diga que no hay (D3), y su dinero entra a la caja en la misma
// transacción. Se anula hasta 2 días después; después, se devuelve.
package mostrador

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/caja"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/pedidos"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/documento"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/fecha"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
	"github.com/sebasBetancourt/marketplace/api/internal/sucursales"
)

const (
	maxLineas      = 100
	maxCantidad    = 100_000
	precioMaximo   = 1_000_000_000
	maxNotas       = 300
	maxMotivo      = 300
	maxBusqueda    = 60
	diasParaAnular = 2 // D7: anular hasta 2 días después; después, devolución
	porPagina      = 50
)

var (
	ErrSoloCuenta    = errors.New("solo un usuario de la distribuidora vende en el mostrador")
	ErrYaAnulada     = errors.New("la venta ya está anulada")
	ErrFueraDePlazo  = errors.New("la venta tiene más de 2 días")
	ErrConDevolucion = errors.New("la venta tiene devoluciones")
	ErrFacturada     = errors.New("la venta está facturada")
)

type Service struct {
	pool  *pgxpool.Pool
	q     *db.Queries
	audit *auditoria.Registrador
}

func NuevoService(pool *pgxpool.Pool, audit *auditoria.Registrador) *Service {
	return &Service{pool: pool, q: db.New(pool), audit: audit}
}

func cuentaDe(actor auth.Sesion) (int64, error) {
	if actor.ProveedorID == nil {
		return 0, ErrSoloCuenta
	}
	return *actor.ProveedorID, nil
}

func (s *Service) evento(ctx context.Context, q *db.Queries, actor auth.Sesion, accion string, id int64, m auth.Meta, datos map[string]any) {
	s.audit.RegistrarCon(ctx, q, auditoria.Evento{
		UsuarioID: &actor.UsuarioID, ProveedorID: actor.ProveedorID, Accion: accion,
		Entidad: "venta_mostrador", EntidadID: &id, IP: m.IP, UserAgent: m.UserAgent, Datos: datos,
	})
}

func texto(v string) pgtype.Text { return pgtype.Text{String: v, Valid: v != ""} }

func ptrInt(v pgtype.Int8) *int64 {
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

// ---------------------------------------------------------------------------
// Búsqueda
// ---------------------------------------------------------------------------

type Producto struct {
	ID     int64  `json:"id"`
	SKU    string `json:"sku"`
	Nombre string `json:"nombre"`
	Unidad string `json:"unidad"`
	Precio *int64 `json:"precio"` // sin IVA; null = se pone al vender
	IvaPct int16  `json:"iva_pct"`
	Stock  int32  `json:"stock"`
}

func (s *Service) Buscar(ctx context.Context, actor auth.Sesion, sucursal *int64, q string) ([]Producto, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return nil, err
	}
	suc, err := sucursales.Resolver(ctx, s.q, actor, sucursal)
	if err != nil {
		return nil, err
	}
	q, err = validacion.Texto("q", q, maxBusqueda, false)
	if err != nil || q == "" {
		return []Producto{}, err
	}
	filas, err := s.q.BuscarProductosMostrador(ctx, db.BuscarProductosMostradorParams{SucursalID: suc, ProveedorID: prov, Q: pgtype.Text{String: q, Valid: true}})
	if err != nil {
		return nil, err
	}
	res := make([]Producto, 0, len(filas))
	for _, f := range filas {
		res = append(res, Producto{
			ID: f.ID, SKU: f.Sku, Nombre: f.Nombre, Unidad: f.UnidadVenta, Precio: ptrInt(f.Precio), IvaPct: f.IvaPct, Stock: f.Stock,
		})
	}
	return res, nil
}

// ---------------------------------------------------------------------------
// Vender
// ---------------------------------------------------------------------------

type LineaNueva struct {
	ProductoID int64  `json:"producto_id"`
	Cantidad   int32  `json:"cantidad"`
	Precio     *int64 `json:"precio"` // sin IVA; sin él, el de la sucursal
}

type NuevaVenta struct {
	SucursalID       *int64       `json:"sucursal_id"`
	ClienteID        *int64       `json:"cliente_id"` // sin él, consumidor final
	Lineas           []LineaNueva `json:"lineas"`
	Pagos            []caja.Pago  `json:"pagos"`
	EfectivoRecibido *int64       `json:"efectivo_recibido"` // para las vueltas
	Notas            string       `json:"notas"`
}

func validarLineas(lineas []LineaNueva) error {
	if len(lineas) == 0 {
		return validacion.Nuevo("lineas", "Agrega al menos un producto")
	}
	if len(lineas) > maxLineas {
		return validacion.Nuevof("lineas", "Una venta tiene como máximo %d productos", maxLineas)
	}
	vistos := map[int64]bool{}
	for _, l := range lineas {
		if vistos[l.ProductoID] {
			return validacion.Nuevo("lineas", "Un producto aparece dos veces: suma las cantidades en una línea")
		}
		vistos[l.ProductoID] = true
		if l.Cantidad <= 0 || l.Cantidad > maxCantidad {
			return validacion.Nuevo("lineas", "Revisa las cantidades")
		}
		if l.Precio != nil && (*l.Precio < 0 || *l.Precio > precioMaximo) {
			return validacion.Nuevo("lineas", "Revisa los precios")
		}
	}
	return nil
}

func (s *Service) Vender(ctx context.Context, actor auth.Sesion, in NuevaVenta, m auth.Meta) (Venta, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return Venta{}, err
	}
	suc, err := sucursales.Resolver(ctx, s.q, actor, in.SucursalID)
	if err != nil {
		return Venta{}, err
	}
	if err := validarLineas(in.Lineas); err != nil {
		return Venta{}, err
	}
	notas, err := validacion.Texto("notas", in.Notas, maxNotas, false)
	if err != nil {
		return Venta{}, err
	}
	var id int64
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		turno, err := q.TurnoAbiertoParaEscribir(ctx, suc)
		if database.NoEncontrado(err) {
			return caja.ErrCajaCerrada
		}
		if err != nil {
			return err
		}
		if in.ClienteID != nil {
			ok, err := q.ClienteEnSucursales(ctx, db.ClienteEnSucursalesParams{
				ClienteID: *in.ClienteID, ProveedorID: pgtype.Int8{Int64: prov, Valid: true}, SucursalIds: []int64{suc},
			})
			if err != nil {
				return err
			}
			if !ok {
				return validacion.Nuevo("cliente_id", "El cliente no es de esta sucursal")
			}
		}
		ids := make([]int64, len(in.Lineas))
		for i, l := range in.Lineas {
			ids[i] = l.ProductoID
		}
		productos, err := q.ProductosParaVenta(ctx, db.ProductosParaVentaParams{
			Ids: ids, SucursalID: suc, ProveedorID: prov,
		})
		if err != nil {
			return err
		}
		porID := map[int64]db.ProductosParaVentaRow{}
		for _, p := range productos {
			porID[p.ID] = p
		}
		// Precio cobrado de cada línea: el de la sucursal o uno menor (D4).
		lineas := make([]pedidos.LineaTotal, len(in.Lineas))
		precios := make([]int64, len(in.Lineas))
		descuento := int64(0)
		for i, l := range in.Lineas {
			p, ok := porID[l.ProductoID]
			if !ok {
				return validacion.Nuevo("lineas", "Un producto no existe, está inactivo o es de otra sucursal")
			}
			switch {
			case l.Precio == nil && !p.Precio.Valid:
				return validacion.Nuevof("lineas", "%s no tiene precio: escribe el precio de venta", p.Nombre)
			case l.Precio == nil:
				precios[i] = p.Precio.Int64
			case p.Precio.Valid && *l.Precio > p.Precio.Int64:
				return validacion.Nuevof("lineas", "%s: el precio no puede ser mayor que el de la sucursal (%s)", p.Nombre, caja.Pesos(p.Precio.Int64))
			default:
				precios[i] = *l.Precio
			}
			if p.Precio.Valid {
				descuento += (p.Precio.Int64 - precios[i]) * int64(l.Cantidad)
			}
			lineas[i] = pedidos.LineaTotal{Precio: &precios[i], Cantidad: l.Cantidad, IvaPct: p.IvaPct}
		}
		t := pedidos.CalcularTotales(lineas, 0)
		if err := caja.ValidarPagos(in.Pagos, t.Total); err != nil {
			return err
		}
		recibido, err := efectivoRecibido(in.Pagos, in.EfectivoRecibido)
		if err != nil {
			return err
		}
		numero, err := q.SiguienteConsecutivo(ctx, db.SiguienteConsecutivoParams{SucursalID: suc, Tipo: "venta_mostrador"})
		if err != nil {
			return err
		}
		prefijo, err := q.PrefijoVenta(ctx, suc)
		if err != nil {
			return err
		}
		cliente := pgtype.Int8{}
		if in.ClienteID != nil {
			cliente = pgtype.Int8{Int64: *in.ClienteID, Valid: true}
		}
		id, err = q.CrearVentaMostrador(ctx, db.CrearVentaMostradorParams{
			ProveedorID: prov, SucursalID: suc, TurnoID: turno.ID, Prefijo: prefijo, Numero: numero, ClienteID: cliente,
			Subtotal: t.Subtotal, Descuento: descuento, Iva: t.IVA, Total: t.Total, EfectivoRecibido: recibido,
			Notas: texto(notas), CreadoPor: actor.UsuarioID,
		})
		if err != nil {
			return err
		}
		// El vendedor del cliente o el de quien vende (informe de ventas por vendedor).
		vendedor, err := q.VendedorParaVenta(ctx, db.VendedorParaVentaParams{
			ClienteID: cliente, SucursalID: suc, UsuarioID: pgtype.Int8{Int64: actor.UsuarioID, Valid: true}, ProveedorID: prov,
		})
		if err != nil {
			return err
		}
		if vendedor > 0 {
			if err := q.FijarVendedorVenta(ctx, db.FijarVendedorVentaParams{ID: id, VendedorID: pgtype.Int8{Int64: vendedor, Valid: true}}); err != nil {
				return err
			}
		}
		numeroTexto := caja.Numero(prefijo, numero)
		sinStock := 0
		for i, l := range in.Lineas {
			p := porID[l.ProductoID]
			falta := p.Stock < l.Cantidad
			if err := q.CrearDetalleVentaMostrador(ctx, db.CrearDetalleVentaMostradorParams{
				VentaID: id, ProductoID: p.ID, Sku: p.Sku, Nombre: p.Nombre, Unidad: p.UnidadVenta, Cantidad: l.Cantidad,
				PrecioLista: p.Precio, Precio: precios[i], IvaPct: p.IvaPct, Base: t.Lineas[i].Base, Iva: t.Lineas[i].IVA,
				Total: t.Lineas[i].Total, SinStock: falta,
			}); err != nil {
				return err
			}
			nota := "Venta " + numeroTexto
			if falta {
				sinStock++
				nota = fmt.Sprintf("Venta %s: vendido sin stock suficiente (había %d): descuadre de inventario", numeroTexto, p.Stock)
			}
			if err := moverStock(ctx, q, p.ID, -l.Cantidad, db.MotivoMovimientoStockVentaMostrador, actor.UsuarioID, nota, id); err != nil {
				return err
			}
		}
		if err := caja.RegistrarPagos(ctx, q, caja.Movimiento{
			ProveedorID: prov, SucursalID: suc, Valor: t.Total, Origen: caja.OrigenVenta, Fecha: fecha.Hoy(),
			UsuarioID: actor.UsuarioID, VentaID: &id,
		}, in.Pagos); err != nil {
			return err
		}
		datos := map[string]any{"numero": numeroTexto, "total": t.Total, "lineas": len(in.Lineas)}
		if descuento > 0 {
			datos["descuento_negociado"] = descuento
		}
		if sinStock > 0 {
			datos["lineas_sin_stock"] = sinStock
		}
		s.evento(ctx, q, actor, auditoria.VentaMostrador, id, m, datos)
		return nil
	})
	if err != nil {
		return Venta{}, err
	}
	return s.Obtener(ctx, actor, id)
}

// efectivoRecibido: lo que entregó el cliente en efectivo, para las vueltas.
// Nunca menos de lo que se cobra en efectivo.
func efectivoRecibido(pagos []caja.Pago, recibido *int64) (pgtype.Int8, error) {
	enEfectivo := int64(-1)
	for _, p := range pagos {
		if p.Medio == caja.Efectivo {
			enEfectivo = p.Valor
		}
	}
	if recibido == nil {
		return pgtype.Int8{}, nil
	}
	if enEfectivo < 0 {
		return pgtype.Int8{}, validacion.Nuevo("efectivo_recibido", "No hay pago en efectivo")
	}
	if *recibido < enEfectivo || *recibido > precioMaximo {
		return pgtype.Int8{}, validacion.Nuevof("efectivo_recibido", "El cliente debe entregar al menos %s", caja.Pesos(enEfectivo))
	}
	return pgtype.Int8{Int64: *recibido, Valid: true}, nil
}

func moverStock(ctx context.Context, q *db.Queries, producto int64, cantidad int32, motivo db.MotivoMovimientoStock, usuario int64, nota string, venta int64) error {
	quedan, err := q.MoverStockMostrador(ctx, db.MoverStockMostradorParams{ID: producto, Cantidad: cantidad})
	if err != nil {
		return err
	}
	return q.CrearMovimientoStockMostrador(ctx, db.CrearMovimientoStockMostradorParams{
		ProductoID: producto, Cantidad: cantidad, Motivo: motivo, UsuarioID: usuario, Nota: texto(nota),
		VentaID: pgtype.Int8{Int64: venta, Valid: true}, StockResultante: quedan,
	})
}

// ---------------------------------------------------------------------------
// Consultar
// ---------------------------------------------------------------------------

type Linea struct {
	ID            int64  `json:"id"`
	ProductoID    int64  `json:"producto_id"`
	SKU           string `json:"sku"`
	Nombre        string `json:"nombre"`
	Unidad        string `json:"unidad"`
	Cantidad      int32  `json:"cantidad"`
	PrecioLista   *int64 `json:"precio_lista"`
	Precio        int64  `json:"precio"`
	IvaPct        int16  `json:"iva_pct"`
	Base          int64  `json:"base"`
	IVA           int64  `json:"iva"`
	Total         int64  `json:"total"`
	SinStock      bool   `json:"sin_stock"`
	Devuelto      int32  `json:"devuelto"`
	TotalDevuelto int64  `json:"total_devuelto"`
}

type PagoVenta struct {
	Medio  string  `json:"medio"`
	Cuenta *string `json:"cuenta"`
	Valor  int64   `json:"valor"`
}

type Devolucion struct {
	ID        int64     `json:"id"`
	Total     int64     `json:"total"`
	Motivo    string    `json:"motivo"`
	Medio     string    `json:"medio"`
	CreadoEn  time.Time `json:"creado_en"`
	CreadoPor string    `json:"creado_por"`
}

type FacturaVenta struct {
	ID       int64   `json:"id"`
	Numero   *string `json:"numero"`
	Estado   string  `json:"estado"`
	Ambiente string  `json:"ambiente"`
}

type Venta struct {
	ID               int64        `json:"id"`
	Numero           string       `json:"numero"`
	SucursalID       int64        `json:"sucursal_id"`
	Sucursal         string       `json:"sucursal"`
	SucursalWhatsApp *string      `json:"sucursal_whatsapp"`
	TurnoID          int64        `json:"turno_id"`
	ClienteID        *int64       `json:"cliente_id"`
	Cliente          *string      `json:"cliente"` // null = consumidor final
	ClienteDocumento *string      `json:"cliente_documento"`
	Lineas           []Linea      `json:"lineas"`
	Subtotal         int64        `json:"subtotal"`
	Descuento        int64        `json:"descuento"` // lo negociado bajo el precio de la sucursal
	IVA              int64        `json:"iva"`
	Total            int64        `json:"total"`
	Pagos            []PagoVenta  `json:"pagos"`
	EfectivoRecibido *int64       `json:"efectivo_recibido"`
	Vueltas          *int64       `json:"vueltas"`
	Notas            *string      `json:"notas"`
	Devoluciones     []Devolucion `json:"devoluciones"`
	Devuelto         int64        `json:"devuelto"`
	Anulada          bool         `json:"anulada"`
	MotivoAnulacion  *string      `json:"motivo_anulacion"`
	// Se puede anular: no anulada, sin devoluciones, sin factura y de hace 2 días o menos.
	PuedeAnular bool `json:"puede_anular"`
	// La factura electrónica de la venta, si se facturó (fase 6).
	Factura *FacturaVenta `json:"factura"`
	// Hay devoluciones de la venta facturada que esperan su nota crédito (D8 de la fase 6).
	NotaPendiente bool      `json:"nota_pendiente"`
	CreadoEn      time.Time `json:"creado_en"`
	Cajero        string    `json:"cajero"`
}

func enPlazo(creado time.Time) bool {
	return !fecha.Dia(creado).Before(fecha.Hoy().AddDate(0, 0, -diasParaAnular))
}

func (s *Service) Obtener(ctx context.Context, actor auth.Sesion, id int64) (Venta, error) {
	v, err := s.q.ObtenerVentaMostrador(ctx, id)
	if database.NoEncontrado(err) {
		return Venta{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return Venta{}, err
	}
	if actor.ProveedorID == nil || *actor.ProveedorID != v.ProveedorID {
		return Venta{}, auth.ErrNoEncontrado
	}
	if _, err := actor.SucursalesVisibles(&v.SucursalID); err != nil {
		return Venta{}, auth.ErrNoEncontrado
	}
	res := Venta{
		ID: v.ID, Numero: caja.Numero(v.Prefijo, v.Numero), SucursalID: v.SucursalID, Sucursal: v.Sucursal,
		SucursalWhatsApp: ptrTexto(v.SucursalWhatsapp), TurnoID: v.TurnoID, ClienteID: ptrInt(v.ClienteID),
		Cliente: ptrTexto(v.Cliente), Subtotal: v.Subtotal, Descuento: v.Descuento, IVA: v.Iva, Total: v.Total,
		EfectivoRecibido: ptrInt(v.EfectivoRecibido), Notas: ptrTexto(v.Notas), Anulada: v.AnuladaEn.Valid,
		MotivoAnulacion: ptrTexto(v.MotivoAnulacion), CreadoEn: v.CreadoEn.Time, Cajero: v.Cajero,
		Lineas: []Linea{}, Pagos: []PagoVenta{}, Devoluciones: []Devolucion{},
	}
	if v.Nit.Valid {
		d := documento.Documento{Tipo: documento.Tipo(v.TipoDocumento.String), Numero: v.Nit.String}
		if v.Dv.Valid {
			dv := int(v.Dv.Int16)
			d.DV = &dv
		}
		t := d.Texto()
		res.ClienteDocumento = &t
	}
	lineas, err := s.q.LineasVentaMostrador(ctx, id)
	if err != nil {
		return Venta{}, err
	}
	for _, l := range lineas {
		res.Lineas = append(res.Lineas, Linea{
			ID: l.ID, ProductoID: l.ProductoID, SKU: l.Sku, Nombre: l.Nombre, Unidad: l.Unidad, Cantidad: l.Cantidad,
			PrecioLista: ptrInt(l.PrecioLista), Precio: l.Precio, IvaPct: l.IvaPct, Base: l.Base, IVA: l.Iva, Total: l.Total,
			SinStock: l.SinStock, Devuelto: l.Devuelto, TotalDevuelto: l.TotalDevuelto,
		})
	}
	pagos, err := s.q.PagosVentaMostrador(ctx, pgtype.Int8{Int64: id, Valid: true})
	if err != nil {
		return Venta{}, err
	}
	enEfectivo := int64(0)
	for _, p := range pagos {
		pv := PagoVenta{Medio: p.Medio, Valor: p.Valor}
		if p.Banco.Valid {
			c := p.Banco.String + " ****" + ultimos4(p.Numero.String)
			pv.Cuenta = &c
		}
		if p.Medio == caja.Efectivo {
			enEfectivo = p.Valor
		}
		res.Pagos = append(res.Pagos, pv)
	}
	if res.EfectivoRecibido != nil {
		vueltas := *res.EfectivoRecibido - enEfectivo
		res.Vueltas = &vueltas
	}
	devs, err := s.q.DevolucionesVentaMostrador(ctx, id)
	if err != nil {
		return Venta{}, err
	}
	for _, d := range devs {
		res.Devoluciones = append(res.Devoluciones, Devolucion{
			ID: d.ID, Total: d.Total, Motivo: d.Motivo, Medio: d.Medio, CreadoEn: d.CreadoEn.Time, CreadoPor: d.CreadoPor,
		})
		res.Devuelto += d.Total
	}
	if v.FacturaID.Valid {
		res.Factura = &FacturaVenta{ID: v.FacturaID.Int64, Numero: ptrTexto(v.FacturaNumero), Estado: v.FacturaEstado.String, Ambiente: v.FacturaAmbiente.String}
	}
	res.NotaPendiente = v.NotaPendiente
	// Una venta facturada no se anula: se corrige con nota crédito.
	res.PuedeAnular = !res.Anulada && len(res.Devoluciones) == 0 && res.Factura == nil && enPlazo(res.CreadoEn)
	return res, nil
}

func ultimos4(n string) string {
	if len(n) <= 4 {
		return n
	}
	return n[len(n)-4:]
}

type FiltroVentas struct {
	SucursalID *int64
	TurnoID    *int64
	Q          string
	Pagina     int32
}

type FilaVenta struct {
	ID         int64     `json:"id"`
	Numero     string    `json:"numero"`
	SucursalID int64     `json:"sucursal_id"`
	Sucursal   string    `json:"sucursal"`
	TurnoID    int64     `json:"turno_id"`
	CreadoEn   time.Time `json:"creado_en"`
	Cliente    *string   `json:"cliente"`
	Total      int64     `json:"total"`
	Devuelto   int64     `json:"devuelto"`
	Medios     []string  `json:"medios"`
	Anulada    bool      `json:"anulada"`
	Cajero     string    `json:"cajero"`
}

type Ventas struct {
	Filas  []FilaVenta `json:"filas"`
	Total  int32       `json:"total"`
	Pagina int32       `json:"pagina"`
}

func (s *Service) Listar(ctx context.Context, actor auth.Sesion, f FiltroVentas) (Ventas, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return Ventas{}, err
	}
	ids, err := actor.SucursalesVisibles(f.SucursalID)
	if err != nil {
		return Ventas{}, err
	}
	q, err := validacion.Texto("q", f.Q, maxBusqueda, false)
	if err != nil {
		return Ventas{}, err
	}
	turno := pgtype.Int8{}
	if f.TurnoID != nil {
		turno = pgtype.Int8{Int64: *f.TurnoID, Valid: true}
	}
	pagina := max(f.Pagina, 1)
	filas, err := s.q.ListarVentasMostrador(ctx, db.ListarVentasMostradorParams{
		ProveedorID: prov, SucursalIds: ids, TurnoID: turno, Q: texto(q),
		Limite: porPagina, Desplazamiento: (pagina - 1) * porPagina,
	})
	if err != nil {
		return Ventas{}, err
	}
	res := Ventas{Filas: make([]FilaVenta, 0, len(filas)), Pagina: pagina}
	for _, f := range filas {
		res.Total = f.TotalFilas
		medios := []string{}
		if f.Medios != "" {
			medios = splitComa(f.Medios)
		}
		res.Filas = append(res.Filas, FilaVenta{
			ID: f.ID, Numero: caja.Numero(f.Prefijo, f.Numero), SucursalID: f.SucursalID, Sucursal: f.Sucursal,
			TurnoID: f.TurnoID, CreadoEn: f.CreadoEn.Time, Cliente: ptrTexto(f.Cliente), Total: f.Total,
			Devuelto: f.Devuelto, Medios: medios, Anulada: f.AnuladaEn.Valid, Cajero: f.Cajero,
		})
	}
	return res, nil
}

func splitComa(v string) []string {
	var res []string
	inicio := 0
	for i := 0; i <= len(v); i++ {
		if i == len(v) || v[i] == ',' {
			res = append(res, v[inicio:i])
			inicio = i + 1
		}
	}
	slices.Sort(res)
	return res
}

// ---------------------------------------------------------------------------
// Anular y devolver
// ---------------------------------------------------------------------------

// ventaParaCambio bloquea la venta y revisa que sea de la sesión.
func ventaParaCambio(ctx context.Context, q *db.Queries, actor auth.Sesion, id int64) (db.VentaParaCambioRow, error) {
	v, err := q.VentaParaCambio(ctx, id)
	if database.NoEncontrado(err) || (err == nil && (actor.ProveedorID == nil || *actor.ProveedorID != v.ProveedorID)) {
		return v, auth.ErrNoEncontrado
	}
	if err != nil {
		return v, err
	}
	if _, err := actor.SucursalesVisibles(&v.SucursalID); err != nil {
		return v, auth.ErrNoEncontrado
	}
	if v.AnuladaEn.Valid {
		return v, ErrYaAnulada
	}
	return v, nil
}

// Anular: todo vuelve, el stock y el dinero (el efectivo sale del turno abierto).
func (s *Service) Anular(ctx context.Context, actor auth.Sesion, id int64, motivo string, m auth.Meta) (Venta, error) {
	if _, err := cuentaDe(actor); err != nil {
		return Venta{}, err
	}
	motivo, err := validacion.Texto("motivo", motivo, maxMotivo, true)
	if err != nil {
		return Venta{}, validacion.Nuevo("motivo", "Escribe por qué anulas la venta")
	}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		v, err := ventaParaCambio(ctx, q, actor, id)
		if err != nil {
			return err
		}
		if !enPlazo(v.CreadoEn.Time) {
			return ErrFueraDePlazo
		}
		if n, err := q.ContarDevolucionesVenta(ctx, id); err != nil {
			return err
		} else if n > 0 {
			return ErrConDevolucion
		}
		if v.FacturaID.Valid {
			return ErrFacturada
		}
		numero := caja.Numero(v.Prefijo, v.Numero)
		lineas, err := q.LineasVentaMostrador(ctx, id)
		if err != nil {
			return err
		}
		for _, l := range lineas {
			if err := moverStock(ctx, q, l.ProductoID, l.Cantidad, db.MotivoMovimientoStockDevolucion, actor.UsuarioID, "Venta "+numero+" anulada", id); err != nil {
				return err
			}
		}
		pagos, err := q.PagosVentaMostrador(ctx, pgtype.Int8{Int64: id, Valid: true})
		if err != nil {
			return err
		}
		for _, p := range pagos {
			if _, err := caja.Registrar(ctx, q, caja.Movimiento{
				ProveedorID: v.ProveedorID, SucursalID: v.SucursalID, Medio: p.Medio, CuentaBancariaID: ptrInt(p.CuentaBancariaID),
				Valor: -p.Valor, Origen: caja.OrigenAnulacionVenta, Fecha: fecha.Hoy(), UsuarioID: actor.UsuarioID, VentaID: &id,
			}); err != nil {
				return err
			}
		}
		if err := q.AnularVentaMostrador(ctx, db.AnularVentaMostradorParams{
			ID: id, UsuarioID: pgtype.Int8{Int64: actor.UsuarioID, Valid: true}, Motivo: texto(motivo),
		}); err != nil {
			return err
		}
		s.evento(ctx, q, actor, auditoria.VentaMostradorAnulada, id, m, map[string]any{"numero": numero, "total": v.Total, "motivo": motivo})
		return nil
	})
	if err != nil {
		return Venta{}, err
	}
	return s.Obtener(ctx, actor, id)
}

type LineaDevolucion struct {
	DetalleID int64 `json:"detalle_id"`
	Cantidad  int32 `json:"cantidad"`
}

type NuevaDevolucion struct {
	Lineas           []LineaDevolucion `json:"lineas"`
	Motivo           string            `json:"motivo"`
	Medio            string            `json:"medio"` // cómo se devuelve el dinero
	CuentaBancariaID *int64            `json:"cuenta_bancaria_id"`
}

// proporcion: la parte de un total que corresponde a "parte" de "de" unidades,
// redondeada a la mitad hacia arriba.
func proporcion(total int64, parte, de int32) int64 {
	return (total*int64(parte)*2 + int64(de)) / (int64(de) * 2)
}

// Devolver: algunas líneas o cantidades, en cualquier momento (D7). El stock
// vuelve y el dinero sale de la caja o de la cuenta. Lo devuelto de una línea
// se calcula para que, devuelta completa, sume exactamente su total.
func (s *Service) Devolver(ctx context.Context, actor auth.Sesion, id int64, in NuevaDevolucion, m auth.Meta) (Venta, error) {
	if _, err := cuentaDe(actor); err != nil {
		return Venta{}, err
	}
	motivo, err := validacion.Texto("motivo", in.Motivo, maxMotivo, true)
	if err != nil {
		return Venta{}, validacion.Nuevo("motivo", "Escribe por qué devuelve")
	}
	if len(in.Lineas) == 0 || len(in.Lineas) > maxLineas {
		return Venta{}, validacion.Nuevo("lineas", "Elige qué devuelve")
	}
	switch in.Medio {
	case caja.Efectivo:
		if in.CuentaBancariaID != nil {
			return Venta{}, validacion.Nuevo("cuenta_bancaria_id", "En efectivo no lleva cuenta bancaria")
		}
	case caja.Transferencia:
		if in.CuentaBancariaID == nil {
			return Venta{}, validacion.Nuevo("cuenta_bancaria_id", "Elige la cuenta de donde sale la devolución")
		}
	default:
		return Venta{}, validacion.Nuevo("medio", "Elige efectivo o transferencia")
	}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		v, err := ventaParaCambio(ctx, q, actor, id)
		if err != nil {
			return err
		}
		lineas, err := q.LineasVentaMostrador(ctx, id)
		if err != nil {
			return err
		}
		porID := map[int64]db.LineasVentaMostradorRow{}
		for _, l := range lineas {
			porID[l.ID] = l
		}
		type parte struct {
			linea    db.LineasVentaMostradorRow
			cantidad int32
			total    int64
		}
		var partes []parte
		total := int64(0)
		vistas := map[int64]bool{}
		for _, ld := range in.Lineas {
			l, ok := porID[ld.DetalleID]
			if !ok || vistas[ld.DetalleID] {
				return validacion.Nuevo("lineas", "Una de las líneas no es de esta venta")
			}
			vistas[ld.DetalleID] = true
			if ld.Cantidad <= 0 || ld.Cantidad > l.Cantidad-l.Devuelto {
				return validacion.Nuevof("lineas", "%s: se pueden devolver hasta %d", l.Nombre, l.Cantidad-l.Devuelto)
			}
			t := proporcion(l.Total, l.Devuelto+ld.Cantidad, l.Cantidad) - proporcion(l.Total, l.Devuelto, l.Cantidad)
			partes = append(partes, parte{linea: l, cantidad: ld.Cantidad, total: t})
			total += t
		}
		if total <= 0 {
			return validacion.Nuevo("lineas", "No hay nada que devolver")
		}
		devID, err := q.CrearDevolucionMostrador(ctx, db.CrearDevolucionMostradorParams{
			ProveedorID: v.ProveedorID, SucursalID: v.SucursalID, VentaID: id, Total: total, Motivo: motivo, CreadoPor: actor.UsuarioID,
		})
		if err != nil {
			return err
		}
		numero := caja.Numero(v.Prefijo, v.Numero)
		for _, p := range partes {
			if err := q.CrearDetalleDevolucionMostrador(ctx, db.CrearDetalleDevolucionMostradorParams{
				DevolucionID: devID, DetalleID: p.linea.ID, Cantidad: p.cantidad, Total: p.total,
			}); err != nil {
				return err
			}
			if err := moverStock(ctx, q, p.linea.ProductoID, p.cantidad, db.MotivoMovimientoStockDevolucion, actor.UsuarioID, "Devolución de la venta "+numero, id); err != nil {
				return err
			}
		}
		if _, err := caja.Registrar(ctx, q, caja.Movimiento{
			ProveedorID: v.ProveedorID, SucursalID: v.SucursalID, Medio: in.Medio, CuentaBancariaID: in.CuentaBancariaID,
			Valor: -total, Origen: caja.OrigenDevolucion, Fecha: fecha.Hoy(), UsuarioID: actor.UsuarioID,
			VentaID: &id, DevolucionID: &devID,
		}); err != nil {
			return err
		}
		// Facturada: la devolución espera su nota crédito, que se emite a mano (D8 de la fase 6).
		if v.FacturaID.Valid {
			if err := q.MarcarDevolucionRequiereNota(ctx, devID); err != nil {
				return err
			}
		}
		s.evento(ctx, q, actor, auditoria.DevolucionMostrador, id, m, map[string]any{
			"numero": numero, "total": total, "medio": in.Medio, "motivo": motivo,
		})
		return nil
	})
	if err != nil {
		return Venta{}, err
	}
	return s.Obtener(ctx, actor, id)
}
