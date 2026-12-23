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
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/bonos"
	"github.com/sebasBetancourt/marketplace/api/internal/cartera"
	"github.com/sebasBetancourt/marketplace/api/internal/catalogo"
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

// BloqueadoError: alguna sucursal del pedido tiene bloqueada a la ferretería.
type BloqueadoError struct{ Bloqueos []catalogo.Bloqueo }

func (e *BloqueadoError) Error() string {
	nombres := make([]string, len(e.Bloqueos))
	for i, b := range e.Bloqueos {
		nombres[i] = b.Proveedor
	}
	return "Comunícate con " + strings.Join(nombres, " y ") + " para enviarles pedidos. Quita sus productos para enviar el resto."
}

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
// IVA de hoy, y congela la regla de bono que aplica), el primer evento de cada
// subpedido, el vínculo con "Mis clientes", el saldo de bonos que la
// ferretería eligió usar y el carrito vacío.
// UsoBono: cuánto saldo de la billetera usar con una distribuidora (por slug).
type UsoBono struct {
	Proveedor string
	Monto     int64
}

func (s *Service) Crear(ctx context.Context, actor auth.Sesion, direccion, notas string, usos []UsoBono, m auth.Meta) (int64, error) {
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
		if err := revisarBloqueos(ctx, q, clienteID, filas); err != nil {
			return err
		}

		pedidoID, err = q.CrearPedido(ctx, db.CrearPedidoParams{
			ClienteID: clienteID, UsuarioID: actor.UsuarioID, DireccionEntrega: direccion,
			Notas: pgtype.Text{String: notas, Valid: notas != ""},
		})
		if err != nil {
			return err
		}

		// Regla de bono de cada línea, congelada hoy (docs/bonos.md). Las reglas son por sucursal.
		reglasPorSucursal := map[int64][]bonos.ReglaVigente{}
		lineas := make([]bonos.Linea, len(filas))
		for i, f := range filas {
			if _, ok := reglasPorSucursal[f.SucursalID]; !ok {
				if reglasPorSucursal[f.SucursalID], err = bonos.ReglasEn(ctx, q, f.SucursalID, time.Now()); err != nil {
					return err
				}
			}
			lineas[i] = bonos.Linea{
				ProductoID: f.ProductoID, CategoriaID: ptrInt8(f.CategoriaID), PadreID: ptrInt8(f.CategoriaPadreID), Cantidad: f.Cantidad,
			}
		}

		// Un subpedido por sucursal (el vendedor). Las filas vienen ordenadas por sucursal.
		subpedidos := map[int64]int64{} // sucursal → subpedido
		porSlug := map[string]int64{}   // slug del vendedor → sucursal
		nombres := map[int64]string{}
		cuentaDe := map[int64]int64{} // sucursal → proveedor (la billetera aún es por cuenta, paso 6)
		totales := map[int64]int64{}  // valor sin IVA conocido por sucursal
		sinPrecio := map[int64]bool{}
		for i, f := range filas {
			subID, ok := subpedidos[f.SucursalID]
			if !ok {
				subID, err = q.CrearSubpedido(ctx, db.CrearSubpedidoParams{
					PedidoID: pedidoID, ProveedorID: f.ProveedorID, SucursalID: f.SucursalID,
				})
				if err != nil {
					return err
				}
				subpedidos[f.SucursalID] = subID
				porSlug[f.ProveedorSlug] = f.SucursalID
				nombres[f.SucursalID] = f.ProveedorNombre
				cuentaDe[f.SucursalID] = f.ProveedorID
				if err := q.MarcarBonoEvaluado(ctx, subID); err != nil {
					return err
				}
				if err := q.RegistrarEventoPedido(ctx, db.RegistrarEventoPedidoParams{
					PedidoProveedorID: subID, EstadoNuevo: db.EstadoPedidoPendiente,
					UsuarioID: pgtype.Int8{Int64: actor.UsuarioID, Valid: true},
				}); err != nil {
					return err
				}
				if err := q.VincularClienteProveedor(ctx, db.VincularClienteProveedorParams{
					ProveedorID: f.ProveedorID, SucursalID: f.SucursalID, ClienteID: clienteID, Origen: db.OrigenClientePedido,
				}); err != nil {
					return err
				}
			}
			regla := bonos.ElegirReglas([]bonos.Linea{lineas[i]}, reglasPorSucursal[f.SucursalID])[0].Aplicada
			reglaID, bp := pgtype.Int8{}, pgtype.Int4{}
			if regla != nil {
				reglaID, bp = pgtype.Int8{Int64: regla.ID, Valid: true}, pgtype.Int4{Int32: regla.PorcentajeBP, Valid: true}
			}
			if err := q.CrearDetallePedido(ctx, db.CrearDetallePedidoParams{
				PedidoProveedorID: subID, ProductoID: f.ProductoID, Sku: f.Sku, Nombre: f.Nombre,
				UnidadVenta: f.UnidadVenta, Cantidad: f.Cantidad, PrecioEstandar: f.Precio, IvaPct: f.IvaPct,
				BonoReglaID: reglaID, BonoBp: bp,
			}); err != nil {
				return err
			}
			// Solo cuenta lo que la ferretería puede ver: el tope no debe revelar precios ocultos.
			if f.Precio.Valid && f.VisibilidadPrecios != db.VisibilidadPreciosOculto {
				totales[f.SucursalID] += f.Precio.Int64 * int64(f.Cantidad)
			} else {
				sinPrecio[f.SucursalID] = true
			}
		}

		// Saldo de bonos que la ferretería eligió usar con cada distribuidora.
		for _, u := range usos {
			if u.Monto == 0 {
				continue
			}
			sucID, ok := porSlug[u.Proveedor]
			if !ok || u.Monto < 0 {
				return validacion.Nuevo("bonos", "Solo puedes usar saldo con los proveedores de este pedido")
			}
			// Con todos los precios conocidos, no se usa más que el valor del pedido.
			if !sinPrecio[sucID] && u.Monto > totales[sucID] {
				return validacion.Nuevof("bonos", "No puedes usar más saldo que el valor del pedido (%s)", bonos.Pesos(totales[sucID]))
			}
			subID := subpedidos[sucID]
			bil := bonos.Billetera{ProveedorID: cuentaDe[sucID], SucursalID: sucID}
			if err := bonos.Usar(ctx, q, bil, clienteID, &subID, u.Monto, db.TipoMovimientoBilleteraUso,
				&actor.UsuarioID, fmt.Sprintf("Pedido #%d", pedidoID), nombres[sucID]); err != nil {
				return err
			}
			if err := q.MarcarBonoUsado(ctx, db.MarcarBonoUsadoParams{ID: subID, BonoUsado: u.Monto}); err != nil {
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
	// Porcentaje de bono congelado al enviar (puntos básicos). nil = la línea no gana bono.
	BonoBP *int32 `json:"bono_bp"`
}

// BonoSubpedido: saldo usado en el subpedido y bono que gana (docs/bonos.md).
type BonoSubpedido struct {
	Usado    int64  `json:"usado"`    // separado de la billetera al enviar
	Aplicado *int64 `json:"aplicado"` // descontado al confirmar
	Ganado   *int64 `json:"ganado"`   // abonado al entregar
	// Bono que ganará al entregarse, con los precios que quien consulta puede ver.
	// nil si alguna línea con bono todavía no tiene precio visible.
	Estimado *int64 `json:"estimado"`
	Lineas   int    `json:"lineas"` // líneas que ganan bono
}

// descontado: el saldo que restará del valor del subpedido. Lo aplicado si ya
// se confirmó; si no, lo reservado (que se aplicará al confirmar).
// bonoParaTotales: el descuento que entra en los totales. Confirmado, el
// aplicado; antes de confirmar, el saldo reservado (se aplicará al confirmar,
// nunca más que el subtotal); cancelado o rechazado sin aplicar, nada.
func bonoParaTotales(estado db.EstadoPedido, b BonoSubpedido) int64 {
	switch {
	case b.Aplicado != nil:
		return *b.Aplicado
	case estado == db.EstadoPedidoPendiente || estado == db.EstadoPedidoEnNegociacion:
		return b.Usado
	}
	return 0
}

func (b BonoSubpedido) descontado() *int64 {
	if b.Aplicado != nil {
		return b.Aplicado
	}
	return &b.Usado
}

// estimarBono calcula el bono que ganará el subpedido con los precios que
// quien consulta puede ver. ok=false si alguna línea con bono no tiene precio
// visible todavía. n es el número de líneas que ganan bono.
func estimarBono(n int, bp func(int) *int32, precio func(int) *int64, cant func(int) int32, aplicado *int64) (estimado int64, ok bool, lineas int) {
	var total int64
	var ganan []bonos.LineaGanada
	ok = true
	for i := 0; i < n; i++ {
		pr := precio(i)
		if pr != nil {
			total += *pr * int64(cant(i))
		}
		b := bp(i)
		if b == nil {
			continue
		}
		lineas++
		if pr == nil {
			ok = false
			continue
		}
		ganan = append(ganan, bonos.LineaGanada{BP: *b, Precio: *pr, Cant: cant(i)})
	}
	if !ok || lineas == 0 {
		return 0, ok, lineas
	}
	var desc int64
	if aplicado != nil {
		desc = min(*aplicado, total)
	}
	for _, v := range bonos.CalcularGanado(ganan, total, desc) {
		estimado += v
	}
	return estimado, true, lineas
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
	Bono BonoSubpedido `json:"bono"`
	// Con los precios que la ferretería puede ver (los ocultos no cuentan).
	Totales Totales `json:"totales"`
	// La guía de despacho vigente (la ferretería la ve y la descarga); null = sin despachar.
	Despachado *GuiaPedido `json:"despachado"`
	// Si la entrega confirmada tiene foto (se descarga por /pedidos/mios/subpedidos/{id}/entrega/foto).
	FotoEntrega bool `json:"foto_entrega"`
	// Sus facturas electrónicas validadas (solo las reales, no las de prueba).
	Facturas      []FacturaPedido `json:"facturas"`
	MotivoEstado  *string         `json:"motivo_estado"`
	ActualizadoEn time.Time       `json:"actualizado_en"`
	PuedeCancelar bool            `json:"puede_cancelar"`
	Items         []ItemCliente   `json:"items"`
	Eventos       []Evento        `json:"eventos"`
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
	for i, sp := range subs {
		it := res.Subpedidos[i].Items
		b := BonoSubpedido{Usado: sp.BonoUsado, Aplicado: ptrInt8(sp.BonoAplicado), Ganado: ptrInt8(sp.BonoGanado)}
		est, ok, n := estimarBono(len(it), func(j int) *int32 { return it[j].BonoBP }, func(j int) *int64 { return it[j].Precio },
			func(j int) int32 { return it[j].Cantidad }, b.descontado())
		b.Lineas = n
		if ok && n > 0 {
			b.Estimado = &est
		}
		res.Subpedidos[i].Bono = b
		lineas := make([]LineaTotal, len(it))
		for j, x := range it {
			lineas[j] = LineaTotal{Precio: x.Precio, Cantidad: x.Cantidad, IvaPct: x.IvaPct}
		}
		res.Subpedidos[i].Totales = CalcularTotales(lineas, bonoParaTotales(sp.Estado, b))
	}
	for _, e := range eventos {
		i := pos[e.PedidoProveedorID]
		res.Subpedidos[i].Eventos = append(res.Subpedidos[i].Eventos, eventoDe(e))
	}
	ids := make([]int64, len(subs))
	for i, sp := range subs {
		ids[i] = sp.ID
	}
	guias, err := s.q.GuiasDeSubpedidos(ctx, ids)
	if err != nil {
		return PedidoCliente{}, err
	}
	for _, g := range guias {
		res.Subpedidos[pos[g.SubpedidoID]].Despachado = guiaPedido(g)
	}
	for i := range res.Subpedidos {
		res.Subpedidos[i].Facturas = []FacturaPedido{}
		if res.Subpedidos[i].Estado == db.EstadoPedidoEntregado {
			_, err := s.q.FotoEntregaDeCliente(ctx, db.FotoEntregaDeClienteParams{SubpedidoID: res.Subpedidos[i].ID, ClienteID: clienteID})
			if err != nil && !database.NoEncontrado(err) {
				return PedidoCliente{}, err
			}
			res.Subpedidos[i].FotoEntrega = err == nil
		}
	}
	facturas, err := s.q.FacturasDeSubpedidos(ctx, ids)
	if err != nil {
		return PedidoCliente{}, err
	}
	for _, f := range facturas {
		if f.Estado == "validada" && f.Ambiente == "produccion" {
			sp := &res.Subpedidos[pos[f.SubpedidoID]]
			sp.Facturas = append(sp.Facturas, facturaPedido(f))
		}
	}
	return res, nil
}

// itemCliente nunca deja ver el precio estándar de una distribuidora que
// oculta sus precios: ahí solo aparece el acordado, cuando exista.
func itemCliente(d db.DetallesDeSubpedidosRow, vis db.VisibilidadPrecios) ItemCliente {
	it := ItemCliente{
		ProductoID: d.ProductoID, SKU: d.Sku, Nombre: d.Nombre, UnidadVenta: d.UnidadVenta,
		Cantidad: d.Cantidad, IvaPct: d.IvaPct, BonoBP: ptrInt4(d.BonoBp),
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
		if err := devolverTodo(ctx, q, sp.ID, actor.UsuarioID, "Pedido cancelado"); err != nil {
			return err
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
	SucursalID *int64 // la elegida en el selector del panel
	Estado     *db.EstadoPedido
	Busqueda   string
	FormaPago  string // contado | credito | sin (confirmado sin forma de pago o sin confirmar)
	FechaDesde string // AAAA-MM-DD, día de creación en hora de Colombia
	FechaHasta string
	Orden      string // recientes | antiguos | cliente | mayor_valor | menor_valor
	Limite     int32
	Desde      int32
}

var ordenesBandeja = []string{"", "recientes", "antiguos", "cliente", "mayor_valor", "menor_valor"}

func fechaFiltro(campo, v string) (pgtype.Date, error) {
	if v == "" {
		return pgtype.Date{}, nil
	}
	t, err := time.Parse(time.DateOnly, v)
	if err != nil {
		return pgtype.Date{}, validacion.Nuevo(campo, "Fecha inválida (AAAA-MM-DD)")
	}
	return pgtype.Date{Time: t, Valid: true}, nil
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
	Sucursal      Referencia      `json:"sucursal"`
	Cliente       struct {
		ID          int64  `json:"id"`
		RazonSocial string `json:"razon_social"`
		Ciudad      string `json:"ciudad"`
	} `json:"cliente"`
	Productos   int64 `json:"productos"`
	TotalSinIva int64 `json:"total_sin_iva"`
	SinPrecio   int64 `json:"sin_precio"`
	// contado | credito; null = sin confirmar (o confirmado antes de la cartera).
	FormaPago *string `json:"forma_pago"`
}

func (s *Service) Bandeja(ctx context.Context, actor auth.Sesion, f Filtro) ([]FilaBandeja, int64, map[db.EstadoPedido]int64, error) {
	prov, err := alcance(actor)
	if err != nil {
		return nil, 0, nil, err
	}
	sucursales, err := actor.SucursalesVisibles(f.SucursalID)
	if err != nil {
		return []FilaBandeja{}, 0, map[db.EstadoPedido]int64{}, nil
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
	if !slices.Contains(ordenesBandeja, f.Orden) {
		return nil, 0, nil, validacion.Nuevo("orden", "Orden inválido")
	}
	if f.FormaPago != "" && f.FormaPago != "contado" && f.FormaPago != "credito" && f.FormaPago != "sin" {
		return nil, 0, nil, validacion.Nuevo("forma_pago", "Forma de pago inválida")
	}
	formaPago := pgtype.Text{String: f.FormaPago, Valid: f.FormaPago != ""}
	desde, err := fechaFiltro("desde", f.FechaDesde)
	if err != nil {
		return nil, 0, nil, err
	}
	hasta, err := fechaFiltro("hasta", f.FechaHasta)
	if err != nil {
		return nil, 0, nil, err
	}
	filas, err := s.q.ListarBandeja(ctx, db.ListarBandejaParams{
		ProveedorID: prov, SucursalIds: sucursales, Estado: estado, Busqueda: busqueda,
		FormaPago: formaPago, Desde: desde, Hasta: hasta, Orden: f.Orden,
		Limite: f.Limite, Desplazamiento: f.Desde,
	})
	if err != nil {
		return nil, 0, nil, err
	}
	total, err := s.q.ContarBandeja(ctx, db.ContarBandejaParams{
		ProveedorID: prov, SucursalIds: sucursales, Estado: estado, Busqueda: busqueda,
		FormaPago: formaPago, Desde: desde, Hasta: hasta,
	})
	if err != nil {
		return nil, 0, nil, err
	}
	conteos, err := s.q.ContarBandejaPorEstado(ctx, db.ContarBandejaPorEstadoParams{ProveedorID: prov, SucursalIds: sucursales})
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
			Sucursal:  Referencia{ID: f.SucursalID, Nombre: f.SucursalNombre},
			Productos: f.Productos, TotalSinIva: f.TotalSinIva, SinPrecio: f.SinPrecio, FormaPago: ptrTexto(f.FormaPago),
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
	BonoBP         *int32 `json:"bono_bp"`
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
	ID               int64           `json:"id"`
	PedidoID         int64           `json:"pedido_id"`
	Estado           db.EstadoPedido `json:"estado"`
	MotivoEstado     *string         `json:"motivo_estado"`
	CreadoEn         time.Time       `json:"creado_en"`
	ActualizadoEn    time.Time       `json:"actualizado_en"`
	DireccionEntrega string          `json:"direccion_entrega"`
	Notas            *string         `json:"notas"`
	Proveedor        Referencia      `json:"proveedor"`
	Sucursal         Referencia      `json:"sucursal"`
	Operador         *Referencia     `json:"operador"`
	// A quién se le atribuye la venta (informe por vendedor); se copia al confirmar.
	Vendedor         *Referencia       `json:"vendedor"`
	Cliente          ClientePanel      `json:"cliente"`
	Items            []ItemPanel       `json:"items"`
	Eventos          []Evento          `json:"eventos"`
	Transiciones     []db.EstadoPedido `json:"transiciones"`
	PreciosEditables bool              `json:"precios_editables"`
	Bono             BonoSubpedido     `json:"bono"`
	// Con los precios guardados (el acordado o, si no hay, el estándar).
	Totales Totales `json:"totales"`
	// contado | credito; null = sin confirmar o confirmado antes de la cartera.
	FormaPago *string `json:"forma_pago"`
	// La cuenta por cobrar (a crédito). null = contado, sin confirmar o sin registrar.
	Cuenta *cartera.CuentaPedido `json:"cuenta"`
	// La guía de despacho vigente; null = sin guía.
	Guia *GuiaPedido `json:"guia"`
	// La prueba de entrega vigente: la confirmada o la que reportó el transportista (fase 10).
	Entrega *EntregaPanel `json:"entrega"`
	// Sus facturas electrónicas (también las de prueba y las que no se validaron).
	Facturas []FacturaPedido `json:"facturas"`
	// Condición del cliente en la sucursal y su cupo: la sugerencia al confirmar.
	Condicion cartera.Condicion `json:"condicion"`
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
	if _, err := actor.SucursalesVisibles(&p.SucursalID); err != nil {
		return SubpedidoPanel{}, auth.ErrNoEncontrado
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
		Sucursal:  Referencia{ID: p.SucursalID, Nombre: p.SucursalNombre},
		Cliente: ClientePanel{
			ID: p.ClienteID, RazonSocial: p.ClienteRazonSocial, NIT: ptrTexto(p.ClienteNit), Ciudad: p.ClienteCiudad,
			Telefono: p.ClienteTelefono, Email: ptrTexto(p.ClienteEmail),
		},
		Items: make([]ItemPanel, len(detalles)), Eventos: make([]Evento, len(eventos)),
		Transiciones: transicionesPanel[p.Estado], PreciosEditables: preciosEditables(p.Estado),
	}
	// Sin permiso para gestionar (un perfil de solo lectura), el pedido se ve
	// pero no ofrece acciones ni precios editables.
	res.FormaPago = ptrTexto(p.FormaPago)
	guias, err := s.q.GuiasDeSubpedidos(ctx, []int64{p.ID})
	if err != nil {
		return SubpedidoPanel{}, err
	}
	for _, g := range guias {
		res.Guia = guiaPedido(g)
	}
	if res.Entrega, err = entregaDe(ctx, s.q, p.ID); err != nil {
		return SubpedidoPanel{}, err
	}
	facturas, err := s.q.FacturasDeSubpedidos(ctx, []int64{p.ID})
	if err != nil {
		return SubpedidoPanel{}, err
	}
	res.Facturas = []FacturaPedido{}
	for _, f := range facturas {
		res.Facturas = append(res.Facturas, facturaPedido(f))
	}
	if res.Cuenta, err = cartera.CuentaDe(ctx, s.q, p.ID); err != nil {
		return SubpedidoPanel{}, err
	}
	if res.Condicion, err = cartera.CondicionDe(ctx, s.q, p.SucursalID, p.ClienteID); err != nil {
		return SubpedidoPanel{}, err
	}
	if !actor.Puede(auth.PermCarteraVer) {
		res.Condicion.Cupo = nil // el cupo es de Cartera; la sugerencia de contado o crédito sí se ve
	}
	if res.Transiciones == nil || !actor.Puede(auth.PermPedidosGestionar) {
		res.Transiciones = []db.EstadoPedido{}
	}
	if !actor.Puede(auth.PermPedidosGestionar) {
		res.PreciosEditables = false
	}
	// Ley 1581: los datos de contacto de la ferretería solo los ve quien tiene
	// el módulo Clientes. El resto ve la razón social y la ciudad.
	if !actor.Puede(auth.PermClientesVer) {
		res.Cliente.NIT, res.Cliente.Email, res.Cliente.Telefono = nil, nil, ""
	}
	if p.VendedorID.Valid {
		res.Vendedor = &Referencia{ID: p.VendedorID.Int64, Nombre: p.VendedorNombre.String}
	}
	if p.OperadorID.Valid {
		res.Operador = &Referencia{ID: p.OperadorID.Int64, Nombre: p.OperadorNombre.String}
	}
	for i, d := range detalles {
		res.Items[i] = ItemPanel{
			ID: d.ID, ProductoID: d.ProductoID, SKU: d.Sku, Nombre: d.Nombre, UnidadVenta: d.UnidadVenta,
			Cantidad: d.Cantidad, PrecioEstandar: ptrInt8(d.PrecioEstandar), PrecioAcordado: ptrInt8(d.PrecioAcordado),
			IvaPct: d.IvaPct, BonoBP: ptrInt4(d.BonoBp), Stock: d.Stock, StockInsuficiente: d.Cantidad > d.Stock,
		}
	}
	// La distribuidora ve sus propios precios: el estimado usa el acordado o el estándar.
	res.Bono = BonoSubpedido{Usado: p.BonoUsado, Aplicado: ptrInt8(p.BonoAplicado), Ganado: ptrInt8(p.BonoGanado)}
	it := res.Items
	precioVisible := func(j int) *int64 {
		if it[j].PrecioAcordado != nil {
			return it[j].PrecioAcordado
		}
		return it[j].PrecioEstandar
	}
	est, ok, n := estimarBono(len(it), func(j int) *int32 { return it[j].BonoBP }, precioVisible,
		func(j int) int32 { return it[j].Cantidad }, res.Bono.descontado())
	res.Bono.Lineas = n
	if ok && n > 0 {
		res.Bono.Estimado = &est
	}
	lineas := make([]LineaTotal, len(it))
	for j := range it {
		lineas[j] = LineaTotal{Precio: precioVisible(j), Cantidad: it[j].Cantidad, IvaPct: it[j].IvaPct}
	}
	res.Totales = CalcularTotales(lineas, bonoParaTotales(res.Estado, res.Bono))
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
	if _, errSuc := actor.SucursalesVisibles(&sp.SucursalID); err == nil && errSuc != nil {
		return db.SubpedidoParaCambioRow{}, auth.ErrNoEncontrado
	}
	return sp, err
}

func (s *Service) CambiarEstado(ctx context.Context, actor auth.Sesion, id int64, nuevo db.EstadoPedido, motivo string, venta VentaPedida, m auth.Meta) error {
	return s.cambiarEstado(ctx, actor, id, nuevo, motivo, venta, nil, m)
}

func (s *Service) cambiarEstado(ctx context.Context, actor auth.Sesion, id int64, nuevo db.EstadoPedido, motivo string, venta VentaPedida, prueba *PruebaEntrega, m auth.Meta) error {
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
			if err := aplicarBono(ctx, q, sp.ID, actor.UsuarioID); err != nil {
				return err
			}
			// Contado o crédito; a crédito nace la cuenta por cobrar (sin vencimiento hasta entregar).
			if err := registrarVenta(ctx, q, actor, sp, venta, cartera.Hoy(), nil, m, s.audit); err != nil {
				return err
			}
			// El vendedor queda copiado: el asignado al cliente o el de quien confirma.
			vendedor, err := q.VendedorParaVenta(ctx, db.VendedorParaVentaParams{
				ClienteID: pgtype.Int8{Int64: sp.ClienteID, Valid: true}, SucursalID: sp.SucursalID,
				UsuarioID: pgtype.Int8{Int64: actor.UsuarioID, Valid: true}, ProveedorID: sp.ProveedorID,
			})
			if err != nil {
				return err
			}
			if vendedor > 0 {
				if err := q.FijarVendedorSubpedido(ctx, db.FijarVendedorSubpedidoParams{ID: sp.ID, VendedorID: pgtype.Int8{Int64: vendedor, Valid: true}}); err != nil {
					return err
				}
			}
		}
		if nuevo == db.EstadoPedidoRechazado {
			if err := devolverTodo(ctx, q, sp.ID, actor.UsuarioID, "Pedido rechazado"); err != nil {
				return err
			}
		}
		if nuevo == db.EstadoPedidoEntregado {
			// La prueba de entrega: la foto del panel, la que reportó el transportista o ninguna (fase 10, D7).
			if err := s.registrarEntrega(ctx, q, actor, sp, prueba, m); err != nil {
				return err
			}
			if err := ganarBono(ctx, q, sp.ID, actor.UsuarioID); err != nil {
				return err
			}
			// El plazo de la cuenta por cobrar corre desde hoy (D5).
			if err := cartera.FijarEntrega(ctx, q, sp.ID, cartera.Hoy()); err != nil {
				return err
			}
			if err := cobrarAlEntregar(ctx, q, actor, sp, venta.Pagos, m, s.audit); err != nil {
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

// ---------------------------------------------------------------------------
// Bonos en el flujo del pedido (docs/bonos.md)
// ---------------------------------------------------------------------------

// aplicarBono, al confirmar: descuenta el saldo separado hasta el total del
// subpedido y devuelve el sobrante a la billetera.
func aplicarBono(ctx context.Context, q *db.Queries, subID, usuarioID int64) error {
	b, err := q.SubpedidoBono(ctx, subID)
	if err != nil {
		return err
	}
	if b.BonoUsado == 0 {
		return q.AplicarBonoSubpedido(ctx, db.AplicarBonoSubpedidoParams{ID: subID, BonoAplicado: pgtype.Int8{Int64: 0, Valid: true}})
	}
	total, err := q.TotalSubpedido(ctx, subID)
	if err != nil {
		return err
	}
	aplicado := min(b.BonoUsado, total)
	if err := bonos.Devolver(ctx, q, bonos.Billetera{ProveedorID: b.ProveedorID, SucursalID: b.SucursalID}, b.ClienteID, subID, b.BonoUsado-aplicado, &usuarioID,
		"Sobrante: el bono no puede superar el total del pedido"); err != nil {
		return err
	}
	return q.AplicarBonoSubpedido(ctx, db.AplicarBonoSubpedidoParams{ID: subID, BonoAplicado: pgtype.Int8{Int64: aplicado, Valid: true}})
}

// devolverTodo, al cancelar o rechazar antes de confirmar: el saldo separado vuelve a la billetera.
func devolverTodo(ctx context.Context, q *db.Queries, subID, usuarioID int64, nota string) error {
	b, err := q.SubpedidoBono(ctx, subID)
	if err != nil {
		return err
	}
	if b.BonoUsado == 0 || b.BonoAplicado.Valid {
		return nil
	}
	return bonos.Devolver(ctx, q, bonos.Billetera{ProveedorID: b.ProveedorID, SucursalID: b.SucursalID}, b.ClienteID, subID, b.BonoUsado, &usuarioID, nota)
}

// ganarBono, al entregar: calcula el bono sobre el precio acordado sin IVA
// (menos el saldo usado, proporcional) y lo abona, un lote por regla.
// Los subpedidos enviados antes del congelamiento se evalúan con las reglas
// vigentes en la fecha del pedido.
func ganarBono(ctx context.Context, q *db.Queries, subID, usuarioID int64) error {
	b, err := q.SubpedidoBono(ctx, subID)
	if err != nil {
		return err
	}
	if b.BonoGanado.Valid {
		return nil // ya se abonó
	}
	detalles, err := q.DetallesParaBono(ctx, subID)
	if err != nil {
		return err
	}
	if !b.BonoEvaluado {
		if err := congelarTarde(ctx, q, b, detalles); err != nil {
			return err
		}
		if detalles, err = q.DetallesParaBono(ctx, subID); err != nil {
			return err
		}
	}
	total, err := q.TotalSubpedido(ctx, subID)
	if err != nil {
		return err
	}
	var lineas []bonos.LineaGanada
	for _, d := range detalles {
		if d.BonoReglaID.Valid && d.BonoBp.Valid {
			lineas = append(lineas, bonos.LineaGanada{ReglaID: d.BonoReglaID.Int64, BP: d.BonoBp.Int32, Precio: d.Precio, Cant: d.Cantidad})
		}
	}
	var aplicado int64
	if b.BonoAplicado.Valid {
		aplicado = b.BonoAplicado.Int64
	}
	var ganado int64
	for reglaID, monto := range bonos.CalcularGanado(lineas, total, aplicado) {
		regla, err := q.ObtenerReglaBono(ctx, db.ObtenerReglaBonoParams{ID: reglaID})
		if err != nil {
			return err
		}
		var vence *int32
		if regla.VenceDias.Valid {
			v := regla.VenceDias.Int32
			vence = &v
		}
		if err := bonos.Abonar(ctx, q, bonos.Billetera{ProveedorID: b.ProveedorID, SucursalID: b.SucursalID}, b.ClienteID, subID, reglaID, monto, vence, &usuarioID); err != nil {
			return err
		}
		ganado += monto
	}
	return q.GanarBonoSubpedido(ctx, db.GanarBonoSubpedidoParams{ID: subID, BonoGanado: pgtype.Int8{Int64: ganado, Valid: true}})
}

// congelarTarde asigna las reglas vigentes en la fecha del pedido a un
// subpedido enviado antes de que existiera el congelamiento.
func congelarTarde(ctx context.Context, q *db.Queries, b db.SubpedidoBonoRow, detalles []db.DetallesParaBonoRow) error {
	reglas, err := bonos.ReglasEn(ctx, q, b.SucursalID, b.CreadoEn.Time)
	if err != nil {
		return err
	}
	ids := make([]int64, len(detalles))
	for i, d := range detalles {
		ids[i] = d.ProductoID
	}
	cats, err := q.CategoriasDeProductos(ctx, ids)
	if err != nil {
		return err
	}
	porProducto := map[int64]db.CategoriasDeProductosRow{}
	for _, c := range cats {
		porProducto[c.ID] = c
	}
	lineas := make([]bonos.Linea, len(detalles))
	for i, d := range detalles {
		c := porProducto[d.ProductoID]
		lineas[i] = bonos.Linea{ProductoID: d.ProductoID, CategoriaID: ptrInt8(c.CategoriaID), PadreID: ptrInt8(c.PadreID), Cantidad: d.Cantidad}
	}
	for i, r := range bonos.ElegirReglas(lineas, reglas) {
		if r.Aplicada == nil {
			continue
		}
		if err := q.FijarBonoDetalle(ctx, db.FijarBonoDetalleParams{
			ID: detalles[i].ID, BonoReglaID: pgtype.Int8{Int64: r.Aplicada.ID, Valid: true},
			BonoBp: pgtype.Int4{Int32: r.Aplicada.PorcentajeBP, Valid: true},
		}); err != nil {
			return err
		}
	}
	return q.MarcarBonoEvaluado(ctx, b.ID)
}

func ptrInt4(v pgtype.Int4) *int32 {
	if !v.Valid {
		return nil
	}
	return &v.Int32
}

// revisarBloqueos: ninguna sucursal del pedido puede tener bloqueada a la
// ferretería (D5). Va en la misma transacción que el pedido.
func revisarBloqueos(ctx context.Context, q *db.Queries, clienteID int64, filas []db.CarritoParaPedidoRow) error {
	var ids []int64
	for _, f := range filas {
		if !slices.Contains(ids, f.SucursalID) {
			ids = append(ids, f.SucursalID)
		}
	}
	vinculos, err := q.VinculosParaPedido(ctx, db.VinculosParaPedidoParams{ClienteID: clienteID, SucursalIds: ids})
	if err != nil {
		return err
	}
	var bloqueos []catalogo.Bloqueo
	for _, v := range vinculos {
		if v.BloqueadoEn.Valid {
			bloqueos = append(bloqueos, catalogo.NuevoBloqueo(v.Slug, v.Nombre, v.Whatsapp, v.MotivoBloqueo))
		}
	}
	if len(bloqueos) > 0 {
		return &BloqueadoError{Bloqueos: bloqueos}
	}
	return nil
}

// GuiaPedido: la guía de despacho vigente de un subpedido (docs/plan-fase4-despacho.md).
type GuiaPedido struct {
	ID          int64     `json:"id"`
	Numero      string    `json:"numero"`
	Despachador string    `json:"despachador_nombre"`
	CreadoEn    time.Time `json:"creado_en"`
}

// FacturaPedido: una factura electrónica de un subpedido (fase 6).
type FacturaPedido struct {
	ID       int64     `json:"id"`
	Numero   *string   `json:"numero"`
	Estado   string    `json:"estado"`
	Ambiente string    `json:"ambiente"`
	Total    int64     `json:"total"`
	ConPDF   bool      `json:"con_pdf"`
	CreadoEn time.Time `json:"creado_en"`
}

func facturaPedido(f db.FacturasDeSubpedidosRow) FacturaPedido {
	return FacturaPedido{ID: f.ID, Numero: ptrTexto(f.Numero), Estado: f.Estado, Ambiente: f.Ambiente, Total: f.Total,
		ConPDF: f.ConPdf, CreadoEn: f.CreadoEn.Time}
}

func guiaPedido(g db.GuiasDeSubpedidosRow) *GuiaPedido {
	return &GuiaPedido{
		ID: g.ID, Numero: fmt.Sprintf("%s-%04d", g.Prefijo, g.Numero), Despachador: g.DespachadorNombre, CreadoEn: g.CreadoEn.Time,
	}
}
