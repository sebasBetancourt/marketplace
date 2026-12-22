package facturacion

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/caja"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/facturacion/factus"
	"github.com/sebasBetancourt/marketplace/api/internal/pedidos"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/fecha"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
	"github.com/sebasBetancourt/marketplace/api/internal/sucursales"
)

const (
	maxLineas    = 200
	maxCantidad  = 100_000
	precioMaximo = 1_000_000_000
)

// ---------------------------------------------------------------------------
// Cliente (copia fija, D4)
// ---------------------------------------------------------------------------

type ClienteFactura struct {
	ID                int64    `json:"id"`
	RazonSocial       string   `json:"razon_social"`
	TipoDocumento     string   `json:"tipo_documento"`
	Numero            string   `json:"numero"`
	DV                string   `json:"dv"`
	Persona           string   `json:"persona"` // juridica | natural
	Direccion         string   `json:"direccion"`
	Telefono          string   `json:"telefono"`
	Email             string   `json:"email"`
	Tributo           string   `json:"tributo"`
	Responsabilidades []string `json:"responsabilidades"`
	Municipio         string   `json:"municipio"`
}

// clienteDe copia los datos fiscales y dice cuáles faltan para facturar.
func clienteDe(ctx context.Context, q *db.Queries, id int64) (ClienteFactura, []string, error) {
	c, err := q.ClienteParaFacturar(ctx, id)
	if err != nil {
		return ClienteFactura{}, nil, err
	}
	res := ClienteFactura{
		ID: c.ID, RazonSocial: c.RazonSocial, TipoDocumento: c.TipoDocumento.String, Numero: c.Nit.String,
		Persona: c.TipoPersona.String, Direccion: c.Direccion, Telefono: c.Telefono, Email: c.Email.String,
		Tributo: c.Tributo, Responsabilidades: c.Responsabilidades, Municipio: c.MunicipioCodigo.String,
	}
	if c.Dv.Valid {
		res.DV = strconv.Itoa(int(c.Dv.Int16))
	}
	var faltan []string
	for _, f := range []struct{ valor, nombre string }{
		{res.TipoDocumento, "tipo de documento"}, {res.Numero, "número de documento"}, {res.Persona, "tipo de persona"},
		{res.Email, "correo de facturación"}, {res.Municipio, "municipio"},
	} {
		if f.valor == "" {
			faltan = append(faltan, f.nombre)
		}
	}
	return res, faltan, nil
}

func errorFaltan(faltan []string) error {
	return validacion.Nuevof("cliente", "Al cliente le faltan datos para facturar: %s. Complétalos en su ficha.", unir(faltan))
}

func unir(xs []string) string {
	switch len(xs) {
	case 0:
		return ""
	case 1:
		return xs[0]
	}
	res := ""
	for i, x := range xs {
		switch {
		case i == 0:
			res = x
		case i == len(xs)-1:
			res += " y " + x
		default:
			res += ", " + x
		}
	}
	return res
}

// ---------------------------------------------------------------------------
// Líneas y totales
// ---------------------------------------------------------------------------

type linea struct {
	DetallePedidoID, DetalleVentaID, DetalleFacturaID, ProductoID *int64
	Codigo, Nombre, Unidad                                        string
	Cantidad                                                      int32
	Precio, Descuento                                             int64
	IvaPct                                                        int16
	Base, IVA, Total                                              int64
	Retenciones                                                   int64 // compras: lo retenido (no cambia el total)
}

// calcular: IVA por línea sobre la base con descuento, redondeado a la mitad
// hacia arriba (la misma regla de pedidos.CalcularTotales).
func (l *linea) calcular() {
	l.Base = l.Precio*int64(l.Cantidad) - l.Descuento
	l.IVA = (l.Base*int64(l.IvaPct) + 50) / 100
	l.Total = l.Base + l.IVA
}

type totales struct{ Subtotal, Descuento, IVA, Total, Retenciones int64 }

func sumar(ls []linea) totales {
	var t totales
	for _, l := range ls {
		t.Subtotal += l.Precio * int64(l.Cantidad)
		t.Descuento += l.Descuento
		t.IVA += l.IVA
		t.Total += l.Total
		t.Retenciones += l.Retenciones
	}
	return t
}

// proporcion: la parte de un valor que corresponde a "parte" de "de" unidades,
// redondeada a la mitad hacia arriba; por partes suma exacto el valor.
func proporcion(valor int64, parte, de int32) int64 {
	if de <= 0 {
		return 0
	}
	return (valor*int64(parte)*2 + int64(de)) / (int64(de) * 2)
}

func ptr(v int64) *int64 { return &v }

// Pago guardado en el documento (para Factus).
type pagoDoc struct {
	Credito bool   `json:"credito"`
	Medio   string `json:"medio"`
	Valor   int64  `json:"valor"`
	Vence   string `json:"vence,omitempty"`
}

func referencia(tipo string) string {
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	prefijo := map[string]string{factus.Factura: "F", factus.NotaCredito: "NC", factus.NotaDebito: "ND",
		factus.DocumentoSoporte: "DS", factus.NotaAjuste: "NA"}[tipo]
	return prefijo + "-" + hex.EncodeToString(b)
}

// emisor: la conexión y el rango de la sucursal para un tipo de documento.
func emisor(ctx context.Context, q *db.Queries, sucursal int64, tipo string) (db.EmisorDeSucursalRow, error) {
	e, err := q.EmisorDeSucursal(ctx, sucursal)
	if err != nil {
		return e, err
	}
	if !e.ConexionFactusID.Valid {
		return e, ErrSinConexion
	}
	if !e.ConexionActiva.Bool {
		return e, ErrConexionInactiva
	}
	rango := map[string]pgtype.Int4{factus.Factura: e.RangoFacturaID, factus.NotaCredito: e.RangoNotaCreditoID, factus.NotaDebito: e.RangoNotaDebitoID,
		factus.DocumentoSoporte: e.RangoDocumentoSoporteID, factus.NotaAjuste: e.RangoNotaAjusteID}[tipo]
	if !rango.Valid {
		return e, ErrSinRango
	}
	return e, nil
}

type nuevoDoc struct {
	ProveedorID, SucursalID int64
	Emisor                  db.EmisorDeSucursalRow
	Tipo                    string
	Origen                  string
	FacturaID               *int64
	Concepto                int16
	VentaID                 *int64
	Cliente                 ClienteFactura
	FormaPago               string
	VenceEn                 *time.Time
	Pagos                   []pagoDoc
	Observacion             string
	Lineas                  []linea
	Subpedidos              []int64
	UsuarioID               int64
	ClienteVenta            int64 // mostrador: el cliente que queda en la venta
	// Compras (documento soporte y nota de ajuste): la contraparte es un
	// tercero; su copia va en Cliente.
	TerceroID   *int64
	CompraID    *int64
	Retenciones []Retencion
}

// crearDoc guarda el documento y sus líneas en estado "enviando".
func crearDoc(ctx context.Context, q *db.Queries, n nuevoDoc) (int64, []int64, error) {
	t := sumar(n.Lineas)
	clienteJSON, _ := json.Marshal(n.Cliente)
	pagosJSON, _ := json.Marshal(n.Pagos)
	retenciones := n.Retenciones
	if retenciones == nil {
		retenciones = []Retencion{}
	}
	retJSON, _ := json.Marshal(retenciones)
	p := db.CrearDocumentoParams{
		ProveedorID: n.ProveedorID, SucursalID: n.SucursalID, ConexionID: n.Emisor.ConexionFactusID.Int64,
		Ambiente: n.Emisor.Ambiente.String, Tipo: n.Tipo, Referencia: referencia(n.Tipo),
		Cliente: clienteJSON, FormaPago: n.FormaPago, Pagos: pagosJSON, Observacion: texto(n.Observacion),
		Subtotal: t.Subtotal, Descuento: t.Descuento, Iva: t.IVA, Total: t.Total, CreadoPor: n.UsuarioID,
		Retenciones: retJSON, TotalRetenciones: t.Retenciones, TerceroID: opcional(n.TerceroID), CompraID: opcional(n.CompraID),
	}
	if n.TerceroID == nil {
		p.ClienteID = pgtype.Int8{Int64: n.Cliente.ID, Valid: true}
	}
	if n.Origen != "" {
		p.Origen = texto(n.Origen)
	}
	if n.FacturaID != nil {
		p.FacturaID = pgtype.Int8{Int64: *n.FacturaID, Valid: true}
		p.Concepto = pgtype.Int2{Int16: n.Concepto, Valid: true}
	}
	if n.VentaID != nil {
		p.VentaMostradorID = pgtype.Int8{Int64: *n.VentaID, Valid: true}
	}
	if n.VenceEn != nil {
		p.VenceEn = pgtype.Date{Time: *n.VenceEn, Valid: true}
	}
	id, err := q.CrearDocumento(ctx, p)
	if err != nil {
		return 0, nil, err
	}
	ids := make([]int64, 0, len(n.Lineas))
	for _, l := range n.Lineas {
		lid, err := q.CrearDetalleDocumento(ctx, db.CrearDetalleDocumentoParams{
			DocumentoID: id, DetallePedidoID: opcional(l.DetallePedidoID), DetalleVentaMostradorID: opcional(l.DetalleVentaID),
			DetalleFacturaID: opcional(l.DetalleFacturaID), ProductoID: opcional(l.ProductoID), Codigo: l.Codigo, Nombre: l.Nombre,
			UnidadDian: l.Unidad, Cantidad: l.Cantidad, Precio: l.Precio, Descuento: l.Descuento, IvaPct: l.IvaPct,
			Base: l.Base, Iva: l.IVA, Total: l.Total,
		})
		if err != nil {
			return 0, nil, err
		}
		ids = append(ids, lid)
	}
	for _, sp := range n.Subpedidos {
		if err := q.AsociarSubpedido(ctx, db.AsociarSubpedidoParams{DocumentoID: id, SubpedidoID: sp}); err != nil {
			return 0, nil, err
		}
	}
	return id, ids, nil
}

func opcional(v *int64) pgtype.Int8 {
	if v == nil {
		return pgtype.Int8{}
	}
	return pgtype.Int8{Int64: *v, Valid: true}
}

// ---------------------------------------------------------------------------
// Facturar
// ---------------------------------------------------------------------------

type LineaPedido struct {
	DetalleID int64 `json:"detalle_id"`
	Cantidad  int32 `json:"cantidad"`
}

type LineaDirecta struct {
	ProductoID *int64 `json:"producto_id"` // sin él, un concepto libre
	Nombre     string `json:"nombre"`
	Unidad     string `json:"unidad"`
	Cantidad   int32  `json:"cantidad"`
	Precio     *int64 `json:"precio"` // sin IVA; sin él, el del producto
	IvaPct     *int16 `json:"iva_pct"`
}

type NuevaFactura struct {
	SucursalID *int64 `json:"sucursal_id"`
	// Uno de los tres orígenes.
	Pedido  []LineaPedido  `json:"pedido"`
	VentaID *int64         `json:"venta_mostrador_id"`
	Directa []LineaDirecta `json:"directa"`
	// Directa: el cliente; mostrador: el de la venta o este.
	ClienteID *int64 `json:"cliente_id"`
	// Directa: contado o crédito; los pagos de contado entran a la caja.
	FormaPago string      `json:"forma_pago"`
	Pagos     []caja.Pago `json:"pagos"`
	// Pedido de contado: con qué medio se pagó (por defecto, efectivo).
	Medio       string `json:"medio"`
	Observacion string `json:"observacion"`
}

// Preparada: lo que se va a emitir (la vista previa la devuelve sin guardar nada).
type Preparada struct {
	Cliente   ClienteFactura `json:"cliente"`
	Faltan    []string       `json:"faltan"`
	FormaPago string         `json:"forma_pago"`
	VenceEn   *time.Time     `json:"vence_en"`
	Lineas    []LineaVista   `json:"lineas"`
	Subtotal  int64          `json:"subtotal"`
	Descuento int64          `json:"descuento"`
	IVA       int64          `json:"iva"`
	Total     int64          `json:"total"`
	Ambiente  string         `json:"ambiente"`
}

type LineaVista struct {
	Codigo    string `json:"codigo"`
	Nombre    string `json:"nombre"`
	Unidad    string `json:"unidad"`
	Cantidad  int32  `json:"cantidad"`
	Precio    int64  `json:"precio"`
	Descuento int64  `json:"descuento"`
	IvaPct    int16  `json:"iva_pct"`
	Total     int64  `json:"total"`
}

var errVistaPrevia = errors.New("vista previa")

// VistaPrevia arma la factura sin guardarla (la transacción se deshace).
func (s *Service) VistaPrevia(ctx context.Context, actor auth.Sesion, in NuevaFactura) (Preparada, error) {
	var res Preparada
	err := database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		n, faltan, err := s.preparar(ctx, q, actor, in, true)
		if err != nil {
			return err
		}
		res = vista(n, faltan)
		return errVistaPrevia
	})
	if errors.Is(err, errVistaPrevia) {
		return res, nil
	}
	return res, err
}

func vista(n nuevoDoc, faltan []string) Preparada {
	t := sumar(n.Lineas)
	p := Preparada{
		Cliente: n.Cliente, Faltan: faltan, FormaPago: n.FormaPago, VenceEn: n.VenceEn, Subtotal: t.Subtotal,
		Descuento: t.Descuento, IVA: t.IVA, Total: t.Total, Ambiente: n.Emisor.Ambiente.String, Lineas: []LineaVista{},
	}
	if p.Faltan == nil {
		p.Faltan = []string{}
	}
	for _, l := range n.Lineas {
		p.Lineas = append(p.Lineas, LineaVista{l.Codigo, l.Nombre, l.Unidad, l.Cantidad, l.Precio, l.Descuento, l.IvaPct, l.Total})
	}
	return p
}

// Facturar guarda la factura y la envía a Factus. Devuelve el documento como quedó.
func (s *Service) Facturar(ctx context.Context, actor auth.Sesion, in NuevaFactura, m auth.Meta) (Documento, error) {
	var id int64
	err := database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		n, faltan, err := s.preparar(ctx, q, actor, in, false)
		if err != nil {
			return err
		}
		if len(faltan) > 0 {
			return errorFaltan(faltan)
		}
		var lineas []int64
		if id, lineas, err = crearDoc(ctx, q, n); err != nil {
			return err
		}
		if err := s.alCrearFactura(ctx, q, n, id, lineas, in); err != nil {
			return err
		}
		t := sumar(n.Lineas)
		s.evento(ctx, q, actor.UsuarioID, n.ProveedorID, auditoria.DocumentoEmitido, "documento_electronico", id, m, map[string]any{
			"tipo": factus.Factura, "origen": n.Origen, "total": t.Total, "ambiente": n.Emisor.Ambiente.String,
		})
		return nil
	})
	if err != nil {
		return Documento{}, err
	}
	s.Enviar(ctx, id)
	return s.Obtener(ctx, actor, id)
}

// preparar arma el documento según su origen. vistaPrevia no exige la caja abierta.
func (s *Service) preparar(ctx context.Context, q *db.Queries, actor auth.Sesion, in NuevaFactura, vistaPrevia bool) (nuevoDoc, []string, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return nuevoDoc{}, nil, err
	}
	obs, err := validacion.Texto("observacion", in.Observacion, maxObservacion, false)
	if err != nil {
		return nuevoDoc{}, nil, err
	}
	origenes := 0
	for _, hay := range []bool{len(in.Pedido) > 0, in.VentaID != nil, len(in.Directa) > 0} {
		if hay {
			origenes++
		}
	}
	if origenes != 1 {
		return nuevoDoc{}, nil, validacion.Nuevo("origen", "Elige qué facturar: líneas de pedidos, una venta de mostrador o una factura directa")
	}
	var n nuevoDoc
	switch {
	case len(in.Pedido) > 0:
		n, err = s.prepararPedidos(ctx, q, actor, prov, in)
	case in.VentaID != nil:
		n, err = s.prepararVenta(ctx, q, actor, prov, in)
	default:
		n, err = s.prepararDirecta(ctx, q, actor, prov, in, vistaPrevia)
	}
	if err != nil {
		return nuevoDoc{}, nil, err
	}
	n.ProveedorID, n.Tipo, n.Observacion, n.UsuarioID = prov, factus.Factura, obs, actor.UsuarioID
	if n.Emisor, err = emisor(ctx, q, n.SucursalID, factus.Factura); err != nil {
		return nuevoDoc{}, nil, err
	}
	cliente, faltan, err := clienteDe(ctx, q, n.Cliente.ID)
	if err != nil {
		return nuevoDoc{}, nil, err
	}
	n.Cliente = cliente
	if len(n.Lineas) == 0 {
		return nuevoDoc{}, nil, validacion.Nuevo("lineas", "No hay nada por facturar")
	}
	return n, faltan, nil
}

// prepararPedidos: líneas de uno o varios subpedidos del mismo cliente y sucursal (D7).
func (s *Service) prepararPedidos(ctx context.Context, q *db.Queries, actor auth.Sesion, prov int64, in NuevaFactura) (nuevoDoc, error) {
	if len(in.Pedido) > maxLineas {
		return nuevoDoc{}, validacion.Nuevof("pedido", "Una factura tiene como máximo %d líneas", maxLineas)
	}
	pedidas := map[int64]int32{}
	ids := make([]int64, 0, len(in.Pedido))
	for _, l := range in.Pedido {
		if l.Cantidad <= 0 || l.Cantidad > maxCantidad || pedidas[l.DetalleID] > 0 {
			return nuevoDoc{}, validacion.Nuevo("pedido", "Revisa las cantidades (y que cada línea aparezca una vez)")
		}
		pedidas[l.DetalleID] = l.Cantidad
		ids = append(ids, l.DetalleID)
	}
	visibles, err := actor.SucursalesVisibles(nil)
	if err != nil {
		return nuevoDoc{}, err
	}
	filtro := db.LineasPorFacturarParams{ProveedorID: prov, SucursalIds: visibles, DetalleIds: ids}
	filas, err := q.LineasPorFacturar(ctx, filtro)
	if err != nil {
		return nuevoDoc{}, err
	}
	if len(filas) != len(ids) {
		return nuevoDoc{}, validacion.Nuevo("pedido", "Una de las líneas no es de un pedido confirmado de tu cuenta")
	}
	// Bloquea los subpedidos y relee: dos facturas a la vez no superan lo pendiente.
	var subs []int64
	for _, f := range filas {
		if !slices.Contains(subs, f.SubpedidoID) {
			subs = append(subs, f.SubpedidoID)
		}
	}
	slices.Sort(subs)
	if err := q.BloquearSubpedidos(ctx, subs); err != nil {
		return nuevoDoc{}, err
	}
	if filas, err = q.LineasPorFacturar(ctx, filtro); err != nil {
		return nuevoDoc{}, err
	}
	descuentos, err := descuentosPorLinea(ctx, q, subs)
	if err != nil {
		return nuevoDoc{}, err
	}
	n := nuevoDoc{Origen: "pedido", Subpedidos: subs, SucursalID: filas[0].SucursalID, Cliente: ClienteFactura{ID: filas[0].ClienteID}}
	forma := filas[0].FormaPago.String
	for _, f := range filas {
		if f.SucursalID != n.SucursalID || f.ClienteID != n.Cliente.ID {
			return nuevoDoc{}, validacion.Nuevo("pedido", "Una factura junta pedidos del mismo cliente y la misma sucursal")
		}
		if f.FormaPago.String != forma {
			return nuevoDoc{}, validacion.Nuevo("pedido", "No se juntan en una factura pedidos de contado y a crédito")
		}
		cant := pedidas[f.DetalleID]
		if pendiente := f.Cantidad - f.Facturado; cant > pendiente {
			return nuevoDoc{}, validacion.Nuevof("pedido", "%s: quedan %d por facturar", f.Nombre, max(pendiente, 0))
		}
		desc := descuentos[f.DetalleID]
		l := linea{
			DetallePedidoID: ptr(f.DetalleID), ProductoID: ptr(f.ProductoID), Codigo: f.Sku, Nombre: f.Nombre,
			Unidad: f.UnidadDian, Cantidad: cant, Precio: f.Precio, IvaPct: f.IvaPct,
			Descuento: proporcion(desc, f.Facturado+cant, f.Cantidad) - proporcion(desc, f.Facturado, f.Cantidad),
		}
		l.calcular()
		n.Lineas = append(n.Lineas, l)
	}
	if _, err := sucursales.Resolver(ctx, q, actor, &n.SucursalID); err != nil {
		return nuevoDoc{}, auth.ErrNoEncontrado
	}
	t := sumar(n.Lineas)
	if forma == "credito" {
		plazo, err := q.PlazoCliente(ctx, db.PlazoClienteParams{SucursalID: n.SucursalID, ClienteID: n.Cliente.ID})
		if err != nil {
			return nuevoDoc{}, err
		}
		vence := fecha.Hoy().AddDate(0, 0, int(plazo))
		n.FormaPago, n.VenceEn = "credito", &vence
		n.Pagos = []pagoDoc{{Credito: true, Medio: "efectivo", Valor: t.Total, Vence: vence.Format(time.DateOnly)}}
	} else {
		medio := in.Medio
		if medio != caja.Transferencia {
			medio = caja.Efectivo
		}
		n.FormaPago, n.Pagos = "contado", []pagoDoc{{Medio: medio, Valor: t.Total}}
	}
	return n, nil
}

// descuentosPorLinea: el bono de cada línea, como lo reparte el pedido.
func descuentosPorLinea(ctx context.Context, q *db.Queries, subs []int64) (map[int64]int64, error) {
	bonos, err := q.BonoDeSubpedidos(ctx, subs)
	if err != nil {
		return nil, err
	}
	lineas, err := q.LineasDeSubpedidosParaTotales(ctx, subs)
	if err != nil {
		return nil, err
	}
	res := map[int64]int64{}
	for _, b := range bonos {
		var ids []int64
		var lt []pedidos.LineaTotal
		for _, l := range lineas {
			if l.PedidoProveedorID == b.ID {
				precio := l.Precio
				ids = append(ids, l.ID)
				lt = append(lt, pedidos.LineaTotal{Precio: &precio, Cantidad: l.Cantidad, IvaPct: l.IvaPct})
			}
		}
		t := pedidos.CalcularTotales(lt, b.BonoAplicado)
		for i, id := range ids {
			if i < len(t.Lineas) {
				res[id] = t.Lineas[i].Descuento
			}
		}
	}
	return res, nil
}

// prepararVenta: lo no devuelto de una venta de mostrador (D8).
func (s *Service) prepararVenta(ctx context.Context, q *db.Queries, actor auth.Sesion, prov int64, in NuevaFactura) (nuevoDoc, error) {
	v, err := q.VentaParaFacturar(ctx, *in.VentaID)
	if database.NoEncontrado(err) || (err == nil && v.ProveedorID != prov) {
		return nuevoDoc{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return nuevoDoc{}, err
	}
	if _, err := actor.SucursalesVisibles(&v.SucursalID); err != nil {
		return nuevoDoc{}, auth.ErrNoEncontrado
	}
	if v.AnuladaEn.Valid {
		return nuevoDoc{}, validacion.Nuevo("venta_mostrador_id", "La venta está anulada")
	}
	if v.FacturaID.Valid {
		return nuevoDoc{}, validacion.Nuevo("venta_mostrador_id", "La venta ya tiene factura")
	}
	cliente := v.ClienteID
	if in.ClienteID != nil {
		cliente = pgtype.Int8{Int64: *in.ClienteID, Valid: true}
	}
	if !cliente.Valid {
		return nuevoDoc{}, validacion.Nuevo("cliente_id", "Elige el cliente de la factura (o regístralo)")
	}
	ok, err := q.ClienteEnSucursales(ctx, db.ClienteEnSucursalesParams{
		ClienteID: cliente.Int64, ProveedorID: pgtype.Int8{Int64: prov, Valid: true}, SucursalIds: []int64{v.SucursalID},
	})
	if err != nil {
		return nuevoDoc{}, err
	}
	if !ok {
		return nuevoDoc{}, validacion.Nuevo("cliente_id", "El cliente no es de esta sucursal")
	}
	filas, err := q.LineasVentaParaFacturar(ctx, v.ID)
	if err != nil {
		return nuevoDoc{}, err
	}
	n := nuevoDoc{Origen: "mostrador", VentaID: &v.ID, SucursalID: v.SucursalID, Cliente: ClienteFactura{ID: cliente.Int64}, FormaPago: "contado"}
	for _, f := range filas {
		quedan := f.Cantidad - f.Devuelto
		if quedan <= 0 {
			continue
		}
		l := linea{DetalleVentaID: ptr(f.ID), ProductoID: ptr(f.ProductoID), Codigo: f.Sku, Nombre: f.Nombre, Unidad: f.UnidadDian,
			Cantidad: quedan, Precio: f.Precio, IvaPct: f.IvaPct}
		l.calcular()
		n.Lineas = append(n.Lineas, l)
	}
	t := sumar(n.Lineas)
	pagos, err := q.PagosVentaParaFacturar(ctx, pgtype.Int8{Int64: v.ID, Valid: true})
	if err != nil {
		return nuevoDoc{}, err
	}
	suma, mayor := int64(0), caja.Efectivo
	var mayorValor int64
	for _, p := range pagos {
		suma += p.Valor
		n.Pagos = append(n.Pagos, pagoDoc{Medio: p.Medio, Valor: p.Valor})
		if p.Valor > mayorValor {
			mayor, mayorValor = p.Medio, p.Valor
		}
	}
	if suma != t.Total { // con devoluciones: un solo pago por lo que quedó
		n.Pagos = []pagoDoc{{Medio: mayor, Valor: t.Total}}
	}
	n.ClienteVenta = cliente.Int64
	return n, nil
}

// prepararDirecta: productos de la sucursal y conceptos libres (D8b).
func (s *Service) prepararDirecta(ctx context.Context, q *db.Queries, actor auth.Sesion, prov int64, in NuevaFactura, vistaPrevia bool) (nuevoDoc, error) {
	suc, err := sucursales.Resolver(ctx, q, actor, in.SucursalID)
	if err != nil {
		return nuevoDoc{}, err
	}
	if in.ClienteID == nil {
		return nuevoDoc{}, validacion.Nuevo("cliente_id", "Elige el cliente de la factura (o regístralo)")
	}
	ok, err := q.ClienteEnSucursales(ctx, db.ClienteEnSucursalesParams{
		ClienteID: *in.ClienteID, ProveedorID: pgtype.Int8{Int64: prov, Valid: true}, SucursalIds: []int64{suc},
	})
	if err != nil {
		return nuevoDoc{}, err
	}
	if !ok {
		return nuevoDoc{}, validacion.Nuevo("cliente_id", "El cliente no es de esta sucursal")
	}
	if len(in.Directa) > maxLineas {
		return nuevoDoc{}, validacion.Nuevof("directa", "Una factura tiene como máximo %d líneas", maxLineas)
	}
	var ids []int64
	for _, l := range in.Directa {
		if l.ProductoID != nil {
			if slices.Contains(ids, *l.ProductoID) {
				return nuevoDoc{}, validacion.Nuevo("directa", "Un producto aparece dos veces: suma las cantidades")
			}
			ids = append(ids, *l.ProductoID)
		}
	}
	productos := map[int64]db.ProductosParaFacturaRow{}
	if len(ids) > 0 {
		filas, err := q.ProductosParaFactura(ctx, db.ProductosParaFacturaParams{Ids: ids, SucursalID: suc, ProveedorID: prov})
		if err != nil {
			return nuevoDoc{}, err
		}
		for _, f := range filas {
			productos[f.ID] = f
		}
	}
	n := nuevoDoc{Origen: "directa", SucursalID: suc, Cliente: ClienteFactura{ID: *in.ClienteID}}
	for _, d := range in.Directa {
		if d.Cantidad <= 0 || d.Cantidad > maxCantidad {
			return nuevoDoc{}, validacion.Nuevo("directa", "Revisa las cantidades")
		}
		if d.Precio != nil && (*d.Precio < 0 || *d.Precio > precioMaximo) {
			return nuevoDoc{}, validacion.Nuevo("directa", "Revisa los precios")
		}
		l := linea{Cantidad: d.Cantidad}
		if d.ProductoID != nil {
			p, ok := productos[*d.ProductoID]
			if !ok {
				return nuevoDoc{}, validacion.Nuevo("directa", "Un producto no existe, está inactivo o es de otra sucursal")
			}
			l.ProductoID, l.Codigo, l.Nombre, l.Unidad, l.IvaPct = ptr(p.ID), p.Sku, p.Nombre, p.UnidadDian, p.IvaPct
			switch {
			case d.Precio != nil:
				l.Precio = *d.Precio
			case p.Precio.Valid:
				l.Precio = p.Precio.Int64
			default:
				return nuevoDoc{}, validacion.Nuevof("directa", "%s no tiene precio: escríbelo", p.Nombre)
			}
		} else {
			nombre, err := validacion.Texto("directa", d.Nombre, 200, true)
			if err != nil || d.Precio == nil {
				return nuevoDoc{}, validacion.Nuevo("directa", "Un concepto libre necesita nombre y precio")
			}
			iva := int16(0)
			if d.IvaPct != nil {
				iva = *d.IvaPct
			}
			if iva != 0 && iva != 5 && iva != 19 {
				return nuevoDoc{}, validacion.Nuevo("directa", "El IVA es 0, 5 o 19 %")
			}
			unidad := d.Unidad
			if unidad == "" {
				unidad = "94"
			}
			l.Codigo, l.Nombre, l.Unidad, l.Precio, l.IvaPct = "CONCEPTO", nombre, unidad, *d.Precio, iva
		}
		l.calcular()
		n.Lineas = append(n.Lineas, l)
	}
	t := sumar(n.Lineas)
	switch in.FormaPago {
	case "credito":
		plazo, err := q.PlazoCliente(ctx, db.PlazoClienteParams{SucursalID: suc, ClienteID: *in.ClienteID})
		if err != nil {
			return nuevoDoc{}, err
		}
		vence := fecha.Hoy().AddDate(0, 0, int(plazo))
		n.FormaPago, n.VenceEn = "credito", &vence
		n.Pagos = []pagoDoc{{Credito: true, Medio: caja.Efectivo, Valor: t.Total, Vence: vence.Format(time.DateOnly)}}
	case "contado", "":
		n.FormaPago = "contado"
		if !vistaPrevia {
			if err := caja.ValidarPagos(in.Pagos, t.Total); err != nil {
				return nuevoDoc{}, err
			}
		}
		for _, p := range in.Pagos {
			n.Pagos = append(n.Pagos, pagoDoc{Medio: p.Medio, Valor: p.Valor})
		}
		if len(n.Pagos) == 0 {
			n.Pagos = []pagoDoc{{Medio: caja.Efectivo, Valor: t.Total}}
		}
	default:
		return nuevoDoc{}, validacion.Nuevo("forma_pago", "Elige contado o crédito")
	}
	return n, nil
}

// alCrearFactura: lo que pasa al guardar (no al validar). Mostrador: la venta
// queda facturada. Directa: sale el stock y, de contado, el cobro entra a la caja.
func (s *Service) alCrearFactura(ctx context.Context, q *db.Queries, n nuevoDoc, id int64, _ []int64, in NuevaFactura) error {
	switch n.Origen {
	case "mostrador":
		return q.FijarFacturaVenta(ctx, db.FijarFacturaVentaParams{
			ID: *n.VentaID, FacturaID: pgtype.Int8{Int64: id, Valid: true}, ClienteID: pgtype.Int8{Int64: n.ClienteVenta, Valid: true},
		})
	case "directa":
		for _, l := range n.Lineas {
			if l.ProductoID == nil {
				continue
			}
			if err := moverStock(ctx, q, *l.ProductoID, -l.Cantidad, db.MotivoMovimientoStockFacturaDirecta, n.UsuarioID,
				fmt.Sprintf("Factura directa (documento %d)", id)); err != nil {
				return err
			}
		}
		if n.FormaPago == "contado" {
			return caja.RegistrarPagos(ctx, q, caja.Movimiento{
				ProveedorID: n.ProveedorID, SucursalID: n.SucursalID, Valor: sumar(n.Lineas).Total, Origen: caja.OrigenCobroFactura,
				Fecha: fecha.Hoy(), UsuarioID: n.UsuarioID, DocumentoID: &id,
			}, in.Pagos)
		}
	}
	return nil
}

func moverStock(ctx context.Context, q *db.Queries, producto int64, cantidad int32, motivo db.MotivoMovimientoStock, usuario int64, nota string) error {
	quedan, err := q.MoverStockDocumento(ctx, db.MoverStockDocumentoParams{ID: producto, Cantidad: cantidad})
	if err != nil {
		return err
	}
	return q.CrearMovimientoStockDocumento(ctx, db.CrearMovimientoStockDocumentoParams{
		ProductoID: producto, Cantidad: cantidad, Motivo: motivo, UsuarioID: usuario, Nota: texto(nota), StockResultante: quedan,
	})
}

// ---------------------------------------------------------------------------
// Enviar a Factus
// ---------------------------------------------------------------------------

// Enviar manda un documento "enviando" a Factus y lo deja validado, rechazado o
// para reintentar. Nunca devuelve error a quien emite: el estado lo dice todo.
func (s *Service) Enviar(ctx context.Context, id int64) {
	validado := false
	err := database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		d, err := q.DocumentoParaEnviar(ctx, id)
		if database.NoEncontrado(err) {
			return nil // otro lo está enviando
		}
		if err != nil || d.Estado != "enviando" {
			return err
		}
		cr, _, err := s.credenciales(ctx, q, d.ProveedorID, d.ConexionID)
		if err != nil {
			return q.MarcarDocumentoReintento(ctx, db.MarcarDocumentoReintentoParams{ID: id, UltimoError: texto("No se pudieron leer las credenciales de Factus")})
		}
		doc, err := construir(ctx, q, d)
		if err != nil {
			return err
		}
		// Menos que el WriteTimeout del servidor (60 s): la respuesta alcanza a salir.
		envio, cancelar := context.WithTimeout(ctx, 40*time.Second)
		defer cancelar()
		res, err := s.fac.Emitir(envio, cr, doc)
		if errors.Is(err, factus.ErrPendiente) {
			// Hay uno pendiente sin validar con esta referencia: se borra y se reenvía (D10).
			if err = s.fac.Borrar(envio, cr, d.Tipo, d.Referencia); err == nil {
				res, err = s.fac.Emitir(envio, cr, doc)
			}
		}
		var rech *factus.ErrRechazo
		switch {
		case err == nil:
			errores, _ := json.Marshal(res.Errores)
			if res.Errores == nil {
				errores = nil
			}
			total := pgtype.Int8{}
			if res.Total > 0 {
				total = pgtype.Int8{Int64: res.Total, Valid: true}
			}
			if err := q.MarcarDocumentoValidado(ctx, db.MarcarDocumentoValidadoParams{
				ID: id, Numero: texto(res.Numero), Cufe: texto(res.CUFE), Qr: texto(res.QR), UrlPublica: texto(res.URLPublica),
				TotalFactus: total, ErroresDian: errores,
			}); err != nil {
				return err
			}
			if err := s.aplicarEfectos(ctx, q, d, res.Numero); err != nil {
				return err
			}
			s.evento(ctx, q, d.CreadoPor, d.ProveedorID, auditoria.DocumentoValidado, "documento_electronico", id, auth.Meta{},
				map[string]any{"tipo": d.Tipo, "numero": res.Numero, "ambiente": d.Ambiente, "total_factus": res.Total})
			validado = true
			return nil
		case errors.As(err, &rech):
			errores, _ := json.Marshal(rech.Errores)
			s.evento(ctx, q, d.CreadoPor, d.ProveedorID, auditoria.DocumentoRechazado, "documento_electronico", id, auth.Meta{},
				map[string]any{"tipo": d.Tipo, "mensaje": rech.Mensaje})
			return q.MarcarDocumentoRechazado(ctx, db.MarcarDocumentoRechazadoParams{ID: id, UltimoError: texto(rech.Mensaje), ErroresDian: errores})
		default:
			return q.MarcarDocumentoReintento(ctx, db.MarcarDocumentoReintentoParams{ID: id, UltimoError: texto(mensajeFactus(err))})
		}
	})
	if err != nil {
		s.log.Error("enviar documento electrónico", "documento", id, "error", err)
		return
	}
	if validado {
		// El PDF y el XML se traen aparte: la respuesta no los espera.
		go s.guardarArchivos(context.WithoutCancel(ctx), id)
	}
}

// construir arma el documento neutral para el Facturador.
func construir(ctx context.Context, q *db.Queries, d db.DocumentoParaEnviarRow) (factus.Documento, error) {
	var c ClienteFactura
	if err := json.Unmarshal(d.Cliente, &c); err != nil {
		return factus.Documento{}, err
	}
	var pagos []pagoDoc
	_ = json.Unmarshal(d.Pagos, &pagos)
	var rets []Retencion
	_ = json.Unmarshal(d.Retenciones, &rets)
	lineas, err := q.LineasDocumento(ctx, d.ID)
	if err != nil {
		return factus.Documento{}, err
	}
	doc := factus.Documento{
		Tipo: d.Tipo, Referencia: d.Referencia, RangoID: int64(d.RangoID), Observacion: d.Observacion.String,
		FacturaNumero: d.FacturaNumero.String, Concepto: int(d.Concepto.Int16),
		Cliente: factus.Cliente{
			TipoDocumento: c.TipoDocumento, Numero: c.Numero, DV: c.DV, Juridica: c.Persona == "juridica", RazonSocial: c.RazonSocial,
			Direccion: c.Direccion, Email: c.Email, Telefono: c.Telefono, Tributo: c.Tributo,
			Responsabilidades: c.Responsabilidades, Municipio: c.Municipio,
		},
	}
	for _, l := range lineas {
		fl := factus.Linea{Codigo: l.Codigo, Nombre: l.Nombre, Unidad: l.UnidadDian, Cantidad: int64(l.Cantidad),
			Precio: l.Precio, Descuento: l.Descuento, IvaPct: l.IvaPct}
		for _, r := range rets {
			fl.Retenciones = append(fl.Retenciones, factus.Retencion{Codigo: r.Codigo, Tarifa: r.Tarifa})
		}
		doc.Lineas = append(doc.Lineas, fl)
	}
	for _, p := range pagos {
		doc.Pagos = append(doc.Pagos, factus.Pago{Credito: p.Credito, Medio: p.Medio, Valor: p.Valor, Vence: p.Vence})
	}
	return doc, nil
}

// guardarArchivos trae el PDF y el XML de Factus y los guarda en privado. Si
// falla, se intenta de nuevo cuando alguien los pida.
func (s *Service) guardarArchivos(ctx context.Context, id int64) {
	d, err := s.q.ObtenerDocumento(ctx, id)
	if err != nil || d.Estado != "validada" {
		return
	}
	cr, _, err := s.credenciales(ctx, s.q, d.ProveedorID, d.ConexionID)
	if err != nil {
		return
	}
	params := db.GuardarArchivosDocumentoParams{ID: id}
	for _, f := range []string{"pdf", "xml"} {
		if (f == "pdf" && d.Pdf.Valid) || (f == "xml" && d.Xml.Valid) {
			continue
		}
		datos, err := s.fac.Descargar(ctx, cr, d.Tipo, d.Numero.String, f)
		if err != nil {
			s.log.Warn("descargar documento de Factus", "documento", id, "formato", f, "error", err)
			continue
		}
		nombre, err := s.archivos.GuardarDocumento(datos, "."+f)
		if err != nil {
			continue
		}
		if f == "pdf" {
			params.Pdf = texto(nombre)
		} else {
			params.Xml = texto(nombre)
		}
	}
	if params.Pdf.Valid || params.Xml.Valid {
		_ = s.q.GuardarArchivosDocumento(ctx, params)
	}
}

// Trabajar reintenta cada minuto los documentos que quedaron "enviando" (D9).
func (s *Service) Trabajar(ctx context.Context) {
	t := time.NewTicker(time.Minute)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			ids, err := s.q.DocumentosPorReintentar(ctx)
			if err != nil {
				s.log.Error("documentos por reintentar", "error", err)
				continue
			}
			for _, id := range ids {
				s.Enviar(ctx, id)
			}
		}
	}
}

// ---------------------------------------------------------------------------
// Reintentar y descartar una rechazada (D10)
// ---------------------------------------------------------------------------

func (s *Service) documentoDeCuenta(ctx context.Context, q *db.Queries, actor auth.Sesion, id int64) (db.ObtenerDocumentoRow, error) {
	d, err := q.ObtenerDocumento(ctx, id)
	if database.NoEncontrado(err) || (err == nil && (actor.ProveedorID == nil || *actor.ProveedorID != d.ProveedorID)) {
		return d, auth.ErrNoEncontrado
	}
	if err != nil {
		return d, err
	}
	if _, err := actor.SucursalesVisibles(&d.SucursalID); err != nil {
		return d, auth.ErrNoEncontrado
	}
	return d, nil
}

// Reintentar toma los datos fiscales corregidos del cliente y reenvía.
func (s *Service) Reintentar(ctx context.Context, actor auth.Sesion, id int64, m auth.Meta) (Documento, error) {
	err := database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		d, err := s.documentoDeCuenta(ctx, q, actor, id)
		if err != nil {
			return err
		}
		if d.Estado != "rechazada" {
			return ErrNoRechazada
		}
		var c ClienteFactura
		var faltan []string
		if d.TerceroID.Valid {
			c, faltan, err = terceroDe(ctx, q, d.TerceroID.Int64)
		} else {
			c, faltan, err = clienteDe(ctx, q, d.ClienteID.Int64)
		}
		if err != nil {
			return err
		}
		if len(faltan) > 0 && d.TerceroID.Valid {
			return errorFaltanTercero(faltan)
		}
		if len(faltan) > 0 {
			return errorFaltan(faltan)
		}
		cliente, _ := json.Marshal(c)
		if err := q.ActualizarClienteDocumento(ctx, db.ActualizarClienteDocumentoParams{ID: id, Cliente: cliente}); err != nil {
			return err
		}
		return q.ReenviarDocumento(ctx, id)
	})
	if err != nil {
		return Documento{}, err
	}
	s.Enviar(ctx, id)
	return s.Obtener(ctx, actor, id)
}

// Descartar una rechazada: nunca llegó a la DIAN. Revierte lo que movió al
// crearse (el stock y el cobro de una directa; la venta de mostrador queda sin factura).
func (s *Service) Descartar(ctx context.Context, actor auth.Sesion, id int64, m auth.Meta) (Documento, error) {
	err := database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		d, err := s.documentoDeCuenta(ctx, q, actor, id)
		if err != nil {
			return err
		}
		if d.Estado != "rechazada" {
			return ErrNoRechazada
		}
		if err := q.DescartarDocumento(ctx, id); err != nil {
			return err
		}
		switch d.Origen.String {
		case "mostrador":
			if err := q.FijarFacturaVenta(ctx, db.FijarFacturaVentaParams{ID: d.VentaMostradorID.Int64}); err != nil {
				return err
			}
		case "directa":
			lineas, err := q.LineasDocumento(ctx, id)
			if err != nil {
				return err
			}
			for _, l := range lineas {
				if l.ProductoID.Valid {
					if err := moverStock(ctx, q, l.ProductoID.Int64, l.Cantidad, db.MotivoMovimientoStockDevolucion, actor.UsuarioID,
						fmt.Sprintf("Factura directa descartada (documento %d)", id)); err != nil {
						return err
					}
				}
			}
			cobros, err := q.CobrosDeDocumento(ctx, pgtype.Int8{Int64: id, Valid: true})
			if err != nil {
				return err
			}
			for _, c := range cobros {
				var cuenta *int64
				if c.CuentaBancariaID.Valid {
					cuenta = &c.CuentaBancariaID.Int64
				}
				if _, err := caja.Registrar(ctx, q, caja.Movimiento{
					ProveedorID: d.ProveedorID, SucursalID: d.SucursalID, Medio: c.Medio, CuentaBancariaID: cuenta, Valor: -c.Valor,
					Origen: caja.OrigenAnulacionCobroFactura, Fecha: fecha.Hoy(), UsuarioID: actor.UsuarioID, DocumentoID: &id,
				}); err != nil {
					return err
				}
			}
		case "compra":
			// El documento soporte nunca llegó a la DIAN: la compra se anula y se revierte (D3).
			if err := revertirCompra(ctx, q, actor.UsuarioID, d.CompraID.Int64, "Documento soporte descartado"); err != nil {
				return err
			}
		}
		if d.Tipo == factus.NotaAjuste {
			if err := revertirNotaAjuste(ctx, q, actor.UsuarioID, d); err != nil {
				return err
			}
		}
		s.evento(ctx, q, actor.UsuarioID, d.ProveedorID, auditoria.DocumentoDescartado, "documento_electronico", id, m,
			map[string]any{"tipo": d.Tipo, "total": d.Total})
		return nil
	})
	if err != nil {
		return Documento{}, err
	}
	return s.Obtener(ctx, actor, id)
}
