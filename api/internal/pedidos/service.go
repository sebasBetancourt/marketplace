// Package pedidos: la ferretería envía su carrito como un pedido, que se
// divide en un subpedido por distribuidora. Cada distribuidora gestiona los
// suyos en la bandeja del dashboard (negocia el precio y cambia el estado).
//
// Quién ve qué sale SIEMPRE de la sesión: la ferretería, de Sesion.ClienteID;
// la distribuidora, de Sesion.ProveedorID. Nunca de la URL ni del body.
package pedidos

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

const (
	direccionMaxima = 300
	notasMaxima     = 1000
	motivoMaximo    = 500
	// Un precio por encima de esto es un error de tipeo (mil millones de pesos por unidad).
	precioMaximo = 1_000_000_000
)

var (
	ErrCarritoVacio       = errors.New("tu carrito está vacío")
	ErrTransicionInvalida = errors.New("el pedido no puede pasar a ese estado")
	ErrFaltanPrecios      = errors.New("hay productos sin precio")
	ErrPreciosCerrados    = errors.New("los precios ya no se pueden cambiar")
)

// NoDisponiblesError: hay productos en el carrito que ya no están a la venta.
type NoDisponiblesError struct{ ProductoIDs []int64 }

func (e *NoDisponiblesError) Error() string { return "hay productos que ya no están disponibles" }

// Transiciones que puede hacer la distribuidora. Se permite confirmar directo
// desde "pendiente" cuando no hay nada que negociar (precio público).
var transicionesPanel = map[db.EstadoPedido][]db.EstadoPedido{
	db.EstadoPedidoPendiente:     {db.EstadoPedidoEnNegociacion, db.EstadoPedidoConfirmado, db.EstadoPedidoRechazado},
	db.EstadoPedidoEnNegociacion: {db.EstadoPedidoConfirmado, db.EstadoPedidoRechazado},
	db.EstadoPedidoConfirmado:    {db.EstadoPedidoEntregado},
}

// La ferretería puede cancelar mientras no esté confirmado.
func cancelable(e db.EstadoPedido) bool {
	return e == db.EstadoPedidoPendiente || e == db.EstadoPedidoEnNegociacion
}

// Los precios se negocian hasta que se confirma.
func preciosEditables(e db.EstadoPedido) bool {
	return e == db.EstadoPedidoPendiente || e == db.EstadoPedidoEnNegociacion
}

func transicionValida(desde, hacia db.EstadoPedido) bool {
	for _, e := range transicionesPanel[desde] {
		if e == hacia {
			return true
		}
	}
	return false
}

type Service struct {
	pool  *pgxpool.Pool
	q     *db.Queries
	audit *auditoria.Registrador
}

func NuevoService(pool *pgxpool.Pool, audit *auditoria.Registrador) *Service {
	return &Service{pool: pool, q: db.New(pool), audit: audit}
}

// ---------------------------------------------------------------------------
// Enviar el pedido
// ---------------------------------------------------------------------------

type DatosEntrega struct {
	RazonSocial string `json:"razon_social"`
	Ciudad      string `json:"ciudad"`
	Direccion   string `json:"direccion"`
}

// Entrega devuelve los datos de la ferretería para precargar el formulario.
func (s *Service) Entrega(ctx context.Context, clienteID int64) (DatosEntrega, error) {
	d, err := s.q.DatosEntregaCliente(ctx, clienteID)
	if err != nil {
		return DatosEntrega{}, err
	}
	return DatosEntrega{RazonSocial: d.RazonSocial, Ciudad: d.Ciudad, Direccion: d.Direccion}, nil
}

// Crear convierte el carrito en un pedido, en una sola transacción: el pedido,
// un subpedido por distribuidora con su detalle (copia SKU, nombre, precio e
// IVA de hoy), el primer evento de cada subpedido, el vínculo con "Mis
// clientes" de cada distribuidora y el carrito vacío.
func (s *Service) Crear(ctx context.Context, actor auth.Sesion, direccion, notas string, m auth.Meta) (int64, error) {
	if actor.ClienteID == nil {
		return 0, auth.ErrNoEncontrado
	}
	clienteID := *actor.ClienteID
	direccion, err := validacion.Texto("direccion_entrega", direccion, direccionMaxima, true)
	if err != nil {
		return 0, err
	}
	notas, err = validacion.Texto("notas", notas, notasMaxima, false)
	if err != nil {
		return 0, err
	}

	var pedidoID int64
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		filas, err := q.CarritoParaPedido(ctx, clienteID)
		if err != nil {
			return err
		}
		if len(filas) == 0 {
			return ErrCarritoVacio
		}
		var noDisponibles []int64
		for _, f := range filas {
			if !f.Disponible {
				noDisponibles = append(noDisponibles, f.ProductoID)
			}
		}
		if len(noDisponibles) > 0 {
			return &NoDisponiblesError{ProductoIDs: noDisponibles}
		}

		pedidoID, err = q.CrearPedido(ctx, db.CrearPedidoParams{
			ClienteID: clienteID, UsuarioID: actor.UsuarioID, DireccionEntrega: direccion,
			Notas: pgtype.Text{String: notas, Valid: notas != ""},
		})
		if err != nil {
			return err
		}

		// Las filas vienen ordenadas por distribuidora.
		subpedidos := map[int64]int64{}
		for _, f := range filas {
			subID, ok := subpedidos[f.ProveedorID]
			if !ok {
				subID, err = q.CrearSubpedido(ctx, db.CrearSubpedidoParams{PedidoID: pedidoID, ProveedorID: f.ProveedorID})
				if err != nil {
					return err
				}
				subpedidos[f.ProveedorID] = subID
				if err := q.RegistrarEventoPedido(ctx, db.RegistrarEventoPedidoParams{
					PedidoProveedorID: subID, EstadoNuevo: db.EstadoPedidoPendiente,
					UsuarioID: pgtype.Int8{Int64: actor.UsuarioID, Valid: true},
				}); err != nil {
					return err
				}
				if err := q.VincularClienteProveedor(ctx, db.VincularClienteProveedorParams{
					ProveedorID: f.ProveedorID, ClienteID: clienteID, Origen: db.OrigenClientePedido,
				}); err != nil {
					return err
				}
			}
			if err := q.CrearDetallePedido(ctx, db.CrearDetallePedidoParams{
				PedidoProveedorID: subID, ProductoID: f.ProductoID, Sku: f.Sku, Nombre: f.Nombre,
				UnidadVenta: f.UnidadVenta, Cantidad: f.Cantidad, PrecioEstandar: f.Precio, IvaPct: f.IvaPct,
			}); err != nil {
				return err
			}
		}
		if err := q.VaciarCarrito(ctx, clienteID); err != nil {
			return err
		}
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &actor.UsuarioID, Accion: auditoria.PedidoCreado, Entidad: "pedido", EntidadID: &pedidoID,
			IP: m.IP, UserAgent: m.UserAgent,
			Datos: map[string]any{"subpedidos": len(subpedidos), "productos": len(filas)},
		})
		return nil
	})
	return pedidoID, err
}

// ---------------------------------------------------------------------------
// "Mis pedidos" de la ferretería
// ---------------------------------------------------------------------------

type ProveedorPedido struct {
	Slug     string  `json:"slug"`
	Nombre   string  `json:"nombre"`
	Ciudad   string  `json:"ciudad"`
	WhatsApp *string `json:"whatsapp"`
}

type SubpedidoResumen struct {
	ID        int64           `json:"id"`
	Proveedor ProveedorPedido `json:"proveedor"`
	Estado    db.EstadoPedido `json:"estado"`
	Productos int64           `json:"productos"`
	Unidades  int64           `json:"unidades"`
}

type PedidoResumen struct {
	ID         int64              `json:"id"`
	CreadoEn   time.Time          `json:"creado_en"`
	Subpedidos []SubpedidoResumen `json:"subpedidos"`
}

type ItemCliente struct {
	ProductoID  int64  `json:"producto_id"`
	SKU         string `json:"sku"`
	Nombre      string `json:"nombre"`
	UnidadVenta string `json:"unidad_venta"`
	Cantidad    int32  `json:"cantidad"`
	// Precio unitario sin IVA que ve la ferretería: el acordado si ya existe;
	// si no, el estándar solo cuando la distribuidora muestra precios. null = a convenir.
	Precio   *int64 `json:"precio"`
	Acordado bool   `json:"acordado"`
	IvaPct   int16  `json:"iva_pct"`
}

type Evento struct {
	EstadoAnterior *db.EstadoPedido `json:"estado_anterior"`
	EstadoNuevo    db.EstadoPedido  `json:"estado_nuevo"`
	Nota           *string          `json:"nota"`
	Usuario        *string          `json:"usuario"`
	CreadoEn       time.Time        `json:"creado_en"`
}

type SubpedidoCliente struct {
	SubpedidoResumen
	MotivoEstado  *string       `json:"motivo_estado"`
	ActualizadoEn time.Time     `json:"actualizado_en"`
	PuedeCancelar bool          `json:"puede_cancelar"`
	Items         []ItemCliente `json:"items"`
	Eventos       []Evento      `json:"eventos"`
}

type PedidoCliente struct {
	ID               int64              `json:"id"`
	CreadoEn         time.Time          `json:"creado_en"`
	DireccionEntrega string             `json:"direccion_entrega"`
	Notas            *string            `json:"notas"`
	Subpedidos       []SubpedidoCliente `json:"subpedidos"`
}

func (s *Service) ListarMios(ctx context.Context, clienteID int64, limite, desde int32) ([]PedidoResumen, int64, error) {
	filas, err := s.q.ListarPedidosCliente(ctx, db.ListarPedidosClienteParams{ClienteID: clienteID, Limite: limite, Desplazamiento: desde})
	if err != nil {
		return nil, 0, err
	}
	total, err := s.q.ContarPedidosCliente(ctx, clienteID)
	if err != nil {
		return nil, 0, err
	}
	ids := make([]int64, len(filas))
	res := make([]PedidoResumen, len(filas))
	pos := map[int64]int{}
	for i, f := range filas {
		ids[i] = f.ID
		pos[f.ID] = i
		res[i] = PedidoResumen{ID: f.ID, CreadoEn: f.CreadoEn.Time, Subpedidos: []SubpedidoResumen{}}
	}
	subs, err := s.q.SubpedidosDePedidos(ctx, ids)
	if err != nil {
		return nil, 0, err
	}
	for _, sp := range subs {
		i := pos[sp.PedidoID]
		res[i].Subpedidos = append(res[i].Subpedidos, resumenDe(sp))
	}
	return res, total, nil
}

func resumenDe(sp db.SubpedidosDePedidosRow) SubpedidoResumen {
	return SubpedidoResumen{
		ID: sp.ID, Estado: sp.Estado, Productos: sp.Productos, Unidades: sp.Unidades,
		Proveedor: ProveedorPedido{Slug: sp.ProveedorSlug, Nombre: sp.ProveedorNombre, Ciudad: sp.ProveedorCiudad, WhatsApp: ptrTexto(sp.ProveedorWhatsapp)},
	}
}

func (s *Service) ObtenerMio(ctx context.Context, clienteID, id int64) (PedidoCliente, error) {
	p, err := s.q.ObtenerPedidoCliente(ctx, db.ObtenerPedidoClienteParams{ID: id, ClienteID: clienteID})
	if database.NoEncontrado(err) {
		return PedidoCliente{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return PedidoCliente{}, err
	}
	subs, err := s.q.SubpedidosDePedidos(ctx, []int64{id})
	if err != nil {
		return PedidoCliente{}, err
	}
	subIDs := make([]int64, len(subs))
	for i, sp := range subs {
		subIDs[i] = sp.ID
	}
	detalles, err := s.q.DetallesDeSubpedidos(ctx, subIDs)
	if err != nil {
		return PedidoCliente{}, err
	}
	eventos, err := s.q.EventosDeSubpedidos(ctx, subIDs)
	if err != nil {
		return PedidoCliente{}, err
	}

	res := PedidoCliente{
		ID: p.ID, CreadoEn: p.CreadoEn.Time, DireccionEntrega: p.DireccionEntrega, Notas: ptrTexto(p.Notas),
		Subpedidos: make([]SubpedidoCliente, len(subs)),
	}
	pos := map[int64]int{}
	for i, sp := range subs {
		pos[sp.ID] = i
		res.Subpedidos[i] = SubpedidoCliente{
			SubpedidoResumen: resumenDe(sp), MotivoEstado: ptrTexto(sp.MotivoEstado),
			ActualizadoEn: sp.ActualizadoEn.Time, PuedeCancelar: cancelable(sp.Estado),
			Items: []ItemCliente{}, Eventos: []Evento{},
		}
	}
	for _, d := range detalles {
		i := pos[d.PedidoProveedorID]
		res.Subpedidos[i].Items = append(res.Subpedidos[i].Items,
			itemCliente(d, subs[i].VisibilidadPrecios))
	}
	for _, e := range eventos {
		i := pos[e.PedidoProveedorID]
		res.Subpedidos[i].Eventos = append(res.Subpedidos[i].Eventos, eventoDe(e))
	}
	return res, nil
}

// itemCliente nunca deja ver el precio estándar de una distribuidora que
// oculta sus precios: ahí solo aparece el acordado, cuando exista.
func itemCliente(d db.DetallesDeSubpedidosRow, vis db.VisibilidadPrecios) ItemCliente {
	it := ItemCliente{
		ProductoID: d.ProductoID, SKU: d.Sku, Nombre: d.Nombre, UnidadVenta: d.UnidadVenta,
		Cantidad: d.Cantidad, IvaPct: d.IvaPct,
	}
	switch {
	case d.PrecioAcordado.Valid:
		it.Precio, it.Acordado = &d.PrecioAcordado.Int64, true
	case d.PrecioEstandar.Valid && vis != db.VisibilidadPreciosOculto:
		it.Precio = &d.PrecioEstandar.Int64
	}
	return it
}

func eventoDe(e db.EventosDeSubpedidosRow) Evento {
	ev := Evento{EstadoNuevo: e.EstadoNuevo, Nota: ptrTexto(e.Nota), Usuario: ptrTexto(e.UsuarioNombre), CreadoEn: e.CreadoEn.Time}
	if e.EstadoAnterior.Valid {
		ev.EstadoAnterior = &e.EstadoAnterior.EstadoPedido
	}
	return ev
}

// CancelarMio: la ferretería cancela uno de sus subpedidos mientras no esté confirmado.
func (s *Service) CancelarMio(ctx context.Context, actor auth.Sesion, subpedidoID int64, motivo string, m auth.Meta) error {
	if actor.ClienteID == nil {
		return auth.ErrNoEncontrado
	}
	motivo, err := validacion.Texto("motivo", motivo, motivoMaximo, false)
	if err != nil {
		return err
	}
	return database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		sp, err := q.SubpedidoParaCambio(ctx, subpedidoID)
		if database.NoEncontrado(err) || (err == nil && sp.ClienteID != *actor.ClienteID) {
			return auth.ErrNoEncontrado
		}
		if err != nil {
			return err
		}
		if !cancelable(sp.Estado) {
			return ErrTransicionInvalida
		}
		return s.cambiar(ctx, q, actor, sp, db.EstadoPedidoCancelado, motivo, auditoria.PedidoCancelado, m, false)
	})
}

// cambiar aplica el estado, registra el evento y la auditoría.
func (s *Service) cambiar(ctx context.Context, q *db.Queries, actor auth.Sesion, sp db.SubpedidoParaCambioRow,
	nuevo db.EstadoPedido, motivo, accion string, m auth.Meta, comoOperador bool) error {
	nota := pgtype.Text{String: motivo, Valid: motivo != ""}
	operador := pgtype.Int8{}
	if comoOperador {
		operador = pgtype.Int8{Int64: actor.UsuarioID, Valid: true}
	}
	if err := q.CambiarEstadoSubpedido(ctx, db.CambiarEstadoSubpedidoParams{
		ID: sp.ID, Estado: nuevo, Motivo: nota, OperadorID: operador,
	}); err != nil {
		return err
	}
	if err := q.RegistrarEventoPedido(ctx, db.RegistrarEventoPedidoParams{
		PedidoProveedorID: sp.ID,
		EstadoAnterior:    db.NullEstadoPedido{EstadoPedido: sp.Estado, Valid: true},
		EstadoNuevo:       nuevo, UsuarioID: pgtype.Int8{Int64: actor.UsuarioID, Valid: true}, Nota: nota,
	}); err != nil {
		return err
	}
	proveedorID := sp.ProveedorID
	s.audit.RegistrarCon(ctx, q, auditoria.Evento{
		UsuarioID: &actor.UsuarioID, ProveedorID: &proveedorID, Accion: accion,
		Entidad: "subpedido", EntidadID: &sp.ID, IP: m.IP, UserAgent: m.UserAgent,
		Datos: map[string]any{"desde": sp.Estado, "hacia": nuevo, "motivo": motivo},
	})
	return nil
}

// ---------------------------------------------------------------------------
// Bandeja del dashboard
// ---------------------------------------------------------------------------

// alcance: la distribuidora de la sesión, o todas (superadmin y operador sin
// distribuidora). Un usuario de distribuidora sin distribuidora no ve nada.
func alcance(actor auth.Sesion) (pgtype.Int8, error) {
	if actor.ProveedorID != nil {
		return pgtype.Int8{Int64: *actor.ProveedorID, Valid: true}, nil
	}
	if actor.Rol == db.RolUsuarioProveedor {
		return pgtype.Int8{}, auth.ErrNoEncontrado
	}
	return pgtype.Int8{}, nil
}

type Filtro struct {
	Estado   *db.EstadoPedido
	Busqueda string
	Limite   int32
	Desde    int32
}

type Referencia struct {
	ID     int64  `json:"id"`
	Nombre string `json:"nombre"`
}

type FilaBandeja struct {
	ID            int64           `json:"id"`
	PedidoID      int64           `json:"pedido_id"`
	Estado        db.EstadoPedido `json:"estado"`
	CreadoEn      time.Time       `json:"creado_en"`
	ActualizadoEn time.Time       `json:"actualizado_en"`
	Proveedor     Referencia      `json:"proveedor"`
	Cliente       struct {
		ID          int64  `json:"id"`
		RazonSocial string `json:"razon_social"`
		Ciudad      string `json:"ciudad"`
	} `json:"cliente"`
	Productos   int64 `json:"productos"`
	TotalSinIva int64 `json:"total_sin_iva"`
	SinPrecio   int64 `json:"sin_precio"`
}

func (s *Service) Bandeja(ctx context.Context, actor auth.Sesion, f Filtro) ([]FilaBandeja, int64, map[db.EstadoPedido]int64, error) {
	prov, err := alcance(actor)
	if err != nil {
		return nil, 0, nil, err
	}
	texto, err := validacion.Texto("q", f.Busqueda, 100, false)
	if err != nil {
		return nil, 0, nil, err
	}
	busqueda := pgtype.Text{String: validacion.EscaparLike(texto), Valid: texto != ""}
	estado := db.NullEstadoPedido{}
	if f.Estado != nil {
		estado = db.NullEstadoPedido{EstadoPedido: *f.Estado, Valid: true}
	}
	filas, err := s.q.ListarBandeja(ctx, db.ListarBandejaParams{
		ProveedorID: prov, Estado: estado, Busqueda: busqueda, Limite: f.Limite, Desplazamiento: f.Desde,
	})
	if err != nil {
		return nil, 0, nil, err
	}
	total, err := s.q.ContarBandeja(ctx, db.ContarBandejaParams{ProveedorID: prov, Estado: estado, Busqueda: busqueda})
	if err != nil {
		return nil, 0, nil, err
	}
	conteos, err := s.q.ContarBandejaPorEstado(ctx, prov)
	if err != nil {
		return nil, 0, nil, err
	}
	porEstado := map[db.EstadoPedido]int64{}
	for _, c := range conteos {
		porEstado[c.Estado] = c.Cantidad
	}
	res := make([]FilaBandeja, len(filas))
	for i, f := range filas {
		res[i] = FilaBandeja{
			ID: f.ID, PedidoID: f.PedidoID, Estado: f.Estado, CreadoEn: f.CreadoEn.Time, ActualizadoEn: f.ActualizadoEn.Time,
			Proveedor: Referencia{ID: f.ProveedorID, Nombre: f.ProveedorNombre},
			Productos: f.Productos, TotalSinIva: f.TotalSinIva, SinPrecio: f.SinPrecio,
		}
		res[i].Cliente.ID, res[i].Cliente.RazonSocial, res[i].Cliente.Ciudad = f.ClienteID, f.ClienteRazonSocial, f.ClienteCiudad
	}
	return res, total, porEstado, nil
}

type ItemPanel struct {
	ID             int64  `json:"id"`
	ProductoID     int64  `json:"producto_id"`
	SKU            string `json:"sku"`
	Nombre         string `json:"nombre"`
	UnidadVenta    string `json:"unidad_venta"`
	Cantidad       int32  `json:"cantidad"`
	PrecioEstandar *int64 `json:"precio_estandar"`
	PrecioAcordado *int64 `json:"precio_acordado"`
	IvaPct         int16  `json:"iva_pct"`
	// Stock actual. Solo se ve en el dashboard; se calcula al consultar.
	Stock             int32 `json:"stock"`
	StockInsuficiente bool  `json:"stock_insuficiente"`
}

type ClientePanel struct {
	ID          int64   `json:"id"`
	RazonSocial string  `json:"razon_social"`
	NIT         *string `json:"nit"`
	Ciudad      string  `json:"ciudad"`
	Telefono    string  `json:"telefono"`
	Email       *string `json:"email"`
}

type SubpedidoPanel struct {
	ID               int64             `json:"id"`
	PedidoID         int64             `json:"pedido_id"`
	Estado           db.EstadoPedido   `json:"estado"`
	MotivoEstado     *string           `json:"motivo_estado"`
	CreadoEn         time.Time         `json:"creado_en"`
	ActualizadoEn    time.Time         `json:"actualizado_en"`
	DireccionEntrega string            `json:"direccion_entrega"`
	Notas            *string           `json:"notas"`
	Proveedor        Referencia        `json:"proveedor"`
	Operador         *Referencia       `json:"operador"`
	Cliente          ClientePanel      `json:"cliente"`
	Items            []ItemPanel       `json:"items"`
	Eventos          []Evento          `json:"eventos"`
	Transiciones     []db.EstadoPedido `json:"transiciones"`
	PreciosEditables bool              `json:"precios_editables"`
}

func (s *Service) ObtenerPanel(ctx context.Context, actor auth.Sesion, id int64) (SubpedidoPanel, error) {
	prov, err := alcance(actor)
	if err != nil {
		return SubpedidoPanel{}, err
	}
	p, err := s.q.ObtenerSubpedidoPanel(ctx, db.ObtenerSubpedidoPanelParams{ID: id, ProveedorID: prov})
	if database.NoEncontrado(err) {
		return SubpedidoPanel{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return SubpedidoPanel{}, err
	}
	detalles, err := s.q.DetallesSubpedidoPanel(ctx, id)
	if err != nil {
		return SubpedidoPanel{}, err
	}
	eventos, err := s.q.EventosDeSubpedidos(ctx, []int64{id})
	if err != nil {
		return SubpedidoPanel{}, err
	}
	res := SubpedidoPanel{
		ID: p.ID, PedidoID: p.PedidoID, Estado: p.Estado, MotivoEstado: ptrTexto(p.MotivoEstado),
		CreadoEn: p.CreadoEn.Time, ActualizadoEn: p.ActualizadoEn.Time,
		DireccionEntrega: p.DireccionEntrega, Notas: ptrTexto(p.Notas),
		Proveedor: Referencia{ID: p.ProveedorID, Nombre: p.ProveedorNombre},
		Cliente: ClientePanel{
			ID: p.ClienteID, RazonSocial: p.ClienteRazonSocial, NIT: ptrTexto(p.ClienteNit), Ciudad: p.ClienteCiudad,
			Telefono: p.ClienteTelefono, Email: ptrTexto(p.ClienteEmail),
		},
		Items: make([]ItemPanel, len(detalles)), Eventos: make([]Evento, len(eventos)),
		Transiciones: transicionesPanel[p.Estado], PreciosEditables: preciosEditables(p.Estado),
	}
	if res.Transiciones == nil {
		res.Transiciones = []db.EstadoPedido{}
	}
	if p.OperadorID.Valid {
		res.Operador = &Referencia{ID: p.OperadorID.Int64, Nombre: p.OperadorNombre.String}
	}
	for i, d := range detalles {
		res.Items[i] = ItemPanel{
			ID: d.ID, ProductoID: d.ProductoID, SKU: d.Sku, Nombre: d.Nombre, UnidadVenta: d.UnidadVenta,
			Cantidad: d.Cantidad, PrecioEstandar: ptrInt8(d.PrecioEstandar), PrecioAcordado: ptrInt8(d.PrecioAcordado),
			IvaPct: d.IvaPct, Stock: d.Stock, StockInsuficiente: d.Cantidad > d.Stock,
		}
	}
	for i, e := range eventos {
		res.Eventos[i] = eventoDe(e)
	}
	return res, nil
}

// bloquear trae el subpedido con FOR UPDATE y verifica que sea de la
// distribuidora de la sesión (si no, "no encontrado": no se revela que existe).
func bloquear(ctx context.Context, q *db.Queries, actor auth.Sesion, id int64) (db.SubpedidoParaCambioRow, error) {
	prov, err := alcance(actor)
	if err != nil {
		return db.SubpedidoParaCambioRow{}, err
	}
	sp, err := q.SubpedidoParaCambio(ctx, id)
	if database.NoEncontrado(err) || (err == nil && prov.Valid && sp.ProveedorID != prov.Int64) {
		return db.SubpedidoParaCambioRow{}, auth.ErrNoEncontrado
	}
	return sp, err
}

func (s *Service) CambiarEstado(ctx context.Context, actor auth.Sesion, id int64, nuevo db.EstadoPedido, motivo string, m auth.Meta) error {
	motivo, err := validacion.Texto("motivo", motivo, motivoMaximo, false)
	if err != nil {
		return err
	}
	if nuevo == db.EstadoPedidoRechazado && motivo == "" {
		return validacion.Nuevo("motivo", "Cuéntale a la ferretería por qué rechazas el pedido")
	}
	return database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		sp, err := bloquear(ctx, q, actor, id)
		if err != nil {
			return err
		}
		if !transicionValida(sp.Estado, nuevo) {
			return ErrTransicionInvalida
		}
		if nuevo == db.EstadoPedidoConfirmado {
			faltan, err := q.ContarDetallesSinPrecio(ctx, sp.ID)
			if err != nil {
				return err
			}
			if faltan > 0 {
				return ErrFaltanPrecios
			}
			if err := q.FijarPreciosAlConfirmar(ctx, sp.ID); err != nil {
				return err
			}
		}
		return s.cambiar(ctx, q, actor, sp, nuevo, motivo, auditoria.PedidoEstado, m, true)
	})
}

type PrecioItem struct {
	DetalleID      int64
	PrecioAcordado *int64 // nil = quitar el acordado (vuelve al estándar)
}

func (s *Service) EditarPrecios(ctx context.Context, actor auth.Sesion, id int64, items []PrecioItem, m auth.Meta) error {
	if len(items) == 0 || len(items) > 200 {
		return validacion.Nuevo("items", "Envía entre 1 y 200 productos")
	}
	for _, it := range items {
		if it.PrecioAcordado != nil && (*it.PrecioAcordado < 0 || *it.PrecioAcordado > precioMaximo) {
			return validacion.Nuevo("items", "Revisa los precios: deben estar entre $0 y $1.000.000.000")
		}
	}
	return database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		sp, err := bloquear(ctx, q, actor, id)
		if err != nil {
			return err
		}
		if !preciosEditables(sp.Estado) {
			return ErrPreciosCerrados
		}
		cambios := make([]map[string]any, 0, len(items))
		for _, it := range items {
			n, err := q.ActualizarPrecioAcordado(ctx, db.ActualizarPrecioAcordadoParams{
				ID: it.DetalleID, PedidoProveedorID: sp.ID, PrecioAcordado: pgInt8(it.PrecioAcordado),
			})
			if err != nil {
				return err
			}
			if n == 0 {
				return validacion.Nuevo("items", "Hay un producto que no es de este pedido")
			}
			cambios = append(cambios, map[string]any{"detalle_id": it.DetalleID, "precio_acordado": it.PrecioAcordado})
		}
		if err := q.AsignarOperadorSubpedido(ctx, db.AsignarOperadorSubpedidoParams{
			ID: sp.ID, OperadorID: pgtype.Int8{Int64: actor.UsuarioID, Valid: true},
		}); err != nil {
			return err
		}
		proveedorID := sp.ProveedorID
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &actor.UsuarioID, ProveedorID: &proveedorID, Accion: auditoria.PedidoPrecios,
			Entidad: "subpedido", EntidadID: &sp.ID, IP: m.IP, UserAgent: m.UserAgent,
			Datos: map[string]any{"items": cambios},
		})
		return nil
	})
}

func ptrTexto(v pgtype.Text) *string {
	if !v.Valid {
		return nil
	}
	return &v.String
}

func ptrInt8(v pgtype.Int8) *int64 {
	if !v.Valid {
		return nil
	}
	return &v.Int64
}

func pgInt8(v *int64) pgtype.Int8 {
	if v == nil {
		return pgtype.Int8{}
	}
	return pgtype.Int8{Int64: *v, Valid: true}
}
