package facturacion

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

type LineaDocumento struct {
	ID         int64  `json:"id"`
	ProductoID *int64 `json:"producto_id"`
	Codigo     string `json:"codigo"`
	Nombre     string `json:"nombre"`
	Unidad     string `json:"unidad"`
	Cantidad   int32  `json:"cantidad"`
	Precio     int64  `json:"precio"`
	Descuento  int64  `json:"descuento"`
	IvaPct     int16  `json:"iva_pct"`
	Base       int64  `json:"base"`
	IVA        int64  `json:"iva"`
	Total      int64  `json:"total"`
	Devuelto   int32  `json:"devuelto"` // de una factura: lo corregido por notas crédito
}

type NotaResumen struct {
	ID       int64     `json:"id"`
	Tipo     string    `json:"tipo"`
	Estado   string    `json:"estado"`
	Concepto int16     `json:"concepto"`
	Numero   *string   `json:"numero"`
	Total    int64     `json:"total"`
	CreadoEn time.Time `json:"creado_en"`
}

type SubpedidoRef struct {
	SubpedidoID int64 `json:"subpedido_id"`
	PedidoID    int64 `json:"pedido_id"`
}

type DevolucionSinNota struct {
	ID       int64     `json:"id"`
	Total    int64     `json:"total"`
	Motivo   string    `json:"motivo"`
	CreadoEn time.Time `json:"creado_en"`
}

type Documento struct {
	ID            int64   `json:"id"`
	SucursalID    int64   `json:"sucursal_id"`
	Sucursal      string  `json:"sucursal"`
	Ambiente      string  `json:"ambiente"` // sandbox = de prueba (D13)
	Tipo          string  `json:"tipo"`
	Estado        string  `json:"estado"` // enviando | validada | rechazada | descartada
	Origen        *string `json:"origen"`
	FacturaID     *int64  `json:"factura_id"`
	FacturaNumero *string `json:"factura_numero"`
	Concepto      *int16  `json:"concepto"`
	VentaID       *int64  `json:"venta_mostrador_id"`
	// La contraparte: el cliente (ventas) o, en un documento soporte o nota de ajuste, el vendedor.
	Cliente          ClienteFactura   `json:"cliente"`
	TerceroID        *int64           `json:"tercero_id"`
	CompraID         *int64           `json:"compra_id"`
	Retenciones      []Retencion      `json:"retenciones"`
	TotalRetenciones int64            `json:"total_retenciones"`
	FormaPago        string           `json:"forma_pago"`
	VenceEn          *time.Time       `json:"vence_en"`
	Observacion      *string          `json:"observacion"`
	Lineas           []LineaDocumento `json:"lineas"`
	Subtotal         int64            `json:"subtotal"`
	Descuento        int64            `json:"descuento"`
	IVA              int64            `json:"iva"`
	Total            int64            `json:"total"`
	TotalFactus      *int64           `json:"total_factus"`
	Numero           *string          `json:"numero"`
	CUFE             *string          `json:"cufe"`
	QR               *string          `json:"qr"`
	URLPublica       *string          `json:"url_publica"`
	ValidadoEn       *time.Time       `json:"validado_en"`
	ErroresDian      map[string]any   `json:"errores_dian"`
	UltimoError      *string          `json:"ultimo_error"`
	Intentos         int32            `json:"intentos"`
	ConPDF           bool             `json:"con_pdf"`
	ConXML           bool             `json:"con_xml"`
	Subpedidos       []SubpedidoRef   `json:"subpedidos"`
	Notas            []NotaResumen    `json:"notas"`
	// Devoluciones de mostrador de esta factura que esperan su nota crédito (D8).
	DevolucionesSinNota []DevolucionSinNota `json:"devoluciones_sin_nota"`
	CreadoEn            time.Time           `json:"creado_en"`
	CreadoPor           string              `json:"creado_por"`
}

func ptrInt8(v pgtype.Int8) *int64 {
	if !v.Valid {
		return nil
	}
	return &v.Int64
}

func (s *Service) Obtener(ctx context.Context, actor auth.Sesion, id int64) (Documento, error) {
	d, err := s.documentoDeCuenta(ctx, s.q, actor, id)
	if err != nil {
		return Documento{}, err
	}
	return s.documento(ctx, d)
}

func (s *Service) documento(ctx context.Context, d db.ObtenerDocumentoRow) (Documento, error) {
	res := Documento{
		ID: d.ID, SucursalID: d.SucursalID, Sucursal: d.Sucursal, Ambiente: d.Ambiente, Tipo: d.Tipo, Estado: d.Estado,
		Origen: ptrTexto(d.Origen), FacturaID: ptrInt8(d.FacturaID), FacturaNumero: ptrTexto(d.FacturaNumero),
		VentaID: ptrInt8(d.VentaMostradorID), FormaPago: d.FormaPago, Observacion: ptrTexto(d.Observacion),
		TerceroID: ptrInt8(d.TerceroID), CompraID: ptrInt8(d.CompraID), TotalRetenciones: d.TotalRetenciones, Retenciones: []Retencion{},
		Subtotal: d.Subtotal, Descuento: d.Descuento, IVA: d.Iva, Total: d.Total, TotalFactus: ptrInt8(d.TotalFactus),
		Numero: ptrTexto(d.Numero), CUFE: ptrTexto(d.Cufe), QR: ptrTexto(d.Qr), URLPublica: ptrTexto(d.UrlPublica),
		ValidadoEn: ptrHora(d.ValidadoEn), UltimoError: ptrTexto(d.UltimoError), Intentos: d.Intentos,
		ConPDF: d.ConPdf, ConXML: d.ConXml, CreadoEn: d.CreadoEn.Time, CreadoPor: d.CreadoPor,
		Lineas: []LineaDocumento{}, Subpedidos: []SubpedidoRef{}, Notas: []NotaResumen{}, DevolucionesSinNota: []DevolucionSinNota{},
	}
	_ = json.Unmarshal(d.Cliente, &res.Cliente)
	_ = json.Unmarshal(d.Retenciones, &res.Retenciones)
	if len(d.ErroresDian) > 0 {
		_ = json.Unmarshal(d.ErroresDian, &res.ErroresDian)
	}
	if d.Concepto.Valid {
		res.Concepto = &d.Concepto.Int16
	}
	if d.VenceEn.Valid {
		res.VenceEn = &d.VenceEn.Time
	}
	lineas, err := s.q.LineasDocumento(ctx, d.ID)
	if err != nil {
		return Documento{}, err
	}
	for _, l := range lineas {
		res.Lineas = append(res.Lineas, LineaDocumento{
			ID: l.ID, ProductoID: ptrInt8(l.ProductoID), Codigo: l.Codigo, Nombre: l.Nombre, Unidad: l.UnidadDian,
			Cantidad: l.Cantidad, Precio: l.Precio, Descuento: l.Descuento, IvaPct: l.IvaPct, Base: l.Base, IVA: l.Iva,
			Total: l.Total, Devuelto: l.Devuelto,
		})
	}
	subs, err := s.q.SubpedidosDeDocumento(ctx, d.ID)
	if err != nil {
		return Documento{}, err
	}
	for _, sp := range subs {
		res.Subpedidos = append(res.Subpedidos, SubpedidoRef{SubpedidoID: sp.SubpedidoID, PedidoID: sp.PedidoID})
	}
	if d.Tipo == "factura" {
		notas, err := s.q.NotasDeFactura(ctx, pgtype.Int8{Int64: d.ID, Valid: true})
		if err != nil {
			return Documento{}, err
		}
		for _, n := range notas {
			res.Notas = append(res.Notas, NotaResumen{ID: n.ID, Tipo: n.Tipo, Estado: n.Estado, Concepto: n.Concepto.Int16,
				Numero: ptrTexto(n.Numero), Total: n.Total, CreadoEn: n.CreadoEn.Time})
		}
		devs, err := s.q.DevolucionesSinNota(ctx, pgtype.Int8{Int64: d.ID, Valid: true})
		if err != nil {
			return Documento{}, err
		}
		for _, dv := range devs {
			res.DevolucionesSinNota = append(res.DevolucionesSinNota, DevolucionSinNota{ID: dv.ID, Total: dv.Total, Motivo: dv.Motivo, CreadoEn: dv.CreadoEn.Time})
		}
	}
	return res, nil
}

type FiltroDocumentos struct {
	SucursalID *int64
	Tipo       string
	Estado     string
	ClienteID  *int64
	Q          string
	Ambiente   string // produccion | sandbox
	Desde      string // AAAA-MM-DD, día de creación en hora de Colombia
	Hasta      string
	Pagina     int32
}

type FilaDocumento struct {
	ID              int64     `json:"id"`
	SucursalID      int64     `json:"sucursal_id"`
	Sucursal        string    `json:"sucursal"`
	Ambiente        string    `json:"ambiente"`
	Tipo            string    `json:"tipo"`
	Estado          string    `json:"estado"`
	Origen          *string   `json:"origen"`
	Numero          *string   `json:"numero"`
	Cliente         string    `json:"cliente"`
	Total           int64     `json:"total"`
	CreadoEn        time.Time `json:"creado_en"`
	FacturaNumero   *string   `json:"factura_numero"`
	AvisoDevolucion bool      `json:"aviso_devolucion"`
}

type Documentos struct {
	Filas  []FilaDocumento `json:"filas"`
	Total  int32           `json:"total"`
	Pagina int32           `json:"pagina"`
}

func (s *Service) Listar(ctx context.Context, actor auth.Sesion, f FiltroDocumentos) (Documentos, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return Documentos{}, err
	}
	ids, err := actor.SucursalesVisibles(f.SucursalID)
	if err != nil {
		return Documentos{}, err
	}
	q, err := validacion.Texto("q", f.Q, 60, false)
	if err != nil {
		return Documentos{}, err
	}
	if f.Ambiente != "" && f.Ambiente != "produccion" && f.Ambiente != "sandbox" {
		return Documentos{}, validacion.Nuevo("ambiente", "Ambiente inválido")
	}
	desde, err := fechaFiltro("desde", f.Desde)
	if err != nil {
		return Documentos{}, err
	}
	hasta, err := fechaFiltro("hasta", f.Hasta)
	if err != nil {
		return Documentos{}, err
	}
	pagina := max(f.Pagina, 1)
	filas, err := s.q.ListarDocumentos(ctx, db.ListarDocumentosParams{
		ProveedorID: prov, SucursalIds: ids, Tipo: texto(f.Tipo), Estado: texto(f.Estado), ClienteID: opcional(f.ClienteID),
		Q: texto(q), Ambiente: texto(f.Ambiente), Desde: desde, Hasta: hasta, Limite: porPagina, Desplazamiento: (pagina - 1) * porPagina,
	})
	if err != nil {
		return Documentos{}, err
	}
	res := Documentos{Filas: make([]FilaDocumento, 0, len(filas)), Pagina: pagina}
	for _, r := range filas {
		res.Total = r.TotalFilas
		res.Filas = append(res.Filas, FilaDocumento{
			ID: r.ID, SucursalID: r.SucursalID, Sucursal: r.Sucursal, Ambiente: r.Ambiente, Tipo: r.Tipo, Estado: r.Estado,
			Origen: ptrTexto(r.Origen), Numero: ptrTexto(r.Numero), Cliente: r.Cliente, Total: r.Total, CreadoEn: r.CreadoEn.Time,
			FacturaNumero: ptrTexto(r.FacturaNumero), AvisoDevolucion: r.AvisoDevolucion,
		})
	}
	return res, nil
}

// ---------------------------------------------------------------------------
// Pedidos por facturar
// ---------------------------------------------------------------------------

type LineaPendiente struct {
	DetalleID int64  `json:"detalle_id"`
	SKU       string `json:"sku"`
	Nombre    string `json:"nombre"`
	Cantidad  int32  `json:"cantidad"`
	Facturado int32  `json:"facturado"`
	Pendiente int32  `json:"pendiente"`
	Precio    int64  `json:"precio"`
	IvaPct    int16  `json:"iva_pct"`
}

type PedidoPendiente struct {
	SubpedidoID int64            `json:"subpedido_id"`
	PedidoID    int64            `json:"pedido_id"`
	Estado      string           `json:"estado"`
	SucursalID  int64            `json:"sucursal_id"`
	ClienteID   int64            `json:"cliente_id"`
	Cliente     string           `json:"cliente"`
	FormaPago   *string          `json:"forma_pago"`
	Lineas      []LineaPendiente `json:"lineas"`
}

// Pendientes: subpedidos confirmados o entregados con algo por facturar.
func (s *Service) Pendientes(ctx context.Context, actor auth.Sesion, sucursal, cliente, subpedido *int64) ([]PedidoPendiente, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return nil, err
	}
	ids, err := actor.SucursalesVisibles(sucursal)
	if err != nil {
		return nil, err
	}
	params := db.LineasPorFacturarParams{ProveedorID: prov, SucursalIds: ids, ClienteID: opcional(cliente)}
	if subpedido != nil {
		params.SubpedidoIds = []int64{*subpedido}
	}
	filas, err := s.q.LineasPorFacturar(ctx, params)
	if err != nil {
		return nil, err
	}
	res := []PedidoPendiente{}
	indice := map[int64]int{}
	for _, f := range filas {
		pendiente := f.Cantidad - f.Facturado
		i, ok := indice[f.SubpedidoID]
		if !ok {
			res = append(res, PedidoPendiente{SubpedidoID: f.SubpedidoID, PedidoID: f.PedidoID, Estado: string(f.Estado),
				SucursalID: f.SucursalID, ClienteID: f.ClienteID, Cliente: f.Cliente, FormaPago: ptrTexto(f.FormaPago), Lineas: []LineaPendiente{}})
			i = len(res) - 1
			indice[f.SubpedidoID] = i
		}
		res[i].Lineas = append(res[i].Lineas, LineaPendiente{DetalleID: f.DetalleID, SKU: f.Sku, Nombre: f.Nombre, Cantidad: f.Cantidad,
			Facturado: f.Facturado, Pendiente: max(pendiente, 0), Precio: f.Precio, IvaPct: f.IvaPct})
	}
	// Solo los que tienen algo pendiente.
	conPendiente := res[:0]
	for _, p := range res {
		for _, l := range p.Lineas {
			if l.Pendiente > 0 {
				conPendiente = append(conPendiente, p)
				break
			}
		}
	}
	return conPendiente, nil
}

// ---------------------------------------------------------------------------
// Archivos
// ---------------------------------------------------------------------------

// ServirArchivo responde el PDF o el XML guardado (si falta, lo trae de Factus).
func (s *Service) ServirArchivo(ctx context.Context, w http.ResponseWriter, r *http.Request, actor auth.Sesion, id int64, formato string, deCliente bool) error {
	var d db.ObtenerDocumentoRow
	var err error
	if deCliente {
		d, err = s.q.ObtenerDocumento(ctx, id)
		if database.NoEncontrado(err) || (err == nil && (actor.ClienteID == nil || !d.ClienteID.Valid || *actor.ClienteID != d.ClienteID.Int64 || d.Ambiente != "produccion")) {
			return auth.ErrNoEncontrado
		}
	} else {
		d, err = s.documentoDeCuenta(ctx, s.q, actor, id)
	}
	if err != nil {
		return err
	}
	if d.Estado != "validada" {
		return auth.ErrNoEncontrado
	}
	nombre := d.Pdf
	if formato == "xml" {
		nombre = d.Xml
	}
	if !nombre.Valid {
		s.guardarArchivos(ctx, id)
		if d, err = s.q.ObtenerDocumento(ctx, id); err != nil {
			return err
		}
		if nombre = d.Pdf; formato == "xml" {
			nombre = d.Xml
		}
		if !nombre.Valid {
			return validacion.Nuevo("archivo", "Factus aún no entrega el archivo. Intenta en unos minutos.")
		}
	}
	s.archivos.Servir(w, r, nombre.String, d.Numero.String)
	return nil
}
