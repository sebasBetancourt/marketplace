// Package despachos: guías de despacho (docs/plan-fase4-despacho.md).
//
// Una guía vigente por subpedido confirmado, numerada por sucursal (GD-0001).
// Al generarla se congela una copia (cliente, dirección de entrega, enlace de
// Maps, líneas y totales) para que imprimirla otro día dé lo mismo. Generarla no
// cambia el estado del pedido (D2).
//
// La guía se abre en el panel (módulo Despachos o pedidos), en la tienda (la
// ferretería, la suya) o con un enlace externo para un transportista sin
// cuenta, que muestra solo lo necesario para entregar (D5b).
package despachos

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/cartera"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/pedidos"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/documento"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

// VigenciaEnlace: cuánto sirve el enlace externo, si antes no se entrega el pedido.
const VigenciaEnlace = 7 * 24 * time.Hour

var (
	ErrSoloCuenta  = errors.New("solo la distribuidora despacha")
	ErrYaTieneGuia = errors.New("el pedido ya tiene una guía vigente")
	ErrGuiaAnulada = errors.New("la guía está anulada")
	ErrYaReportada = errors.New("la entrega ya se reportó")
)

type Service struct {
	pool  *pgxpool.Pool
	q     *db.Queries
	audit *auditoria.Registrador
}

func NuevoService(pool *pgxpool.Pool, audit *auditoria.Registrador) *Service {
	return &Service{pool: pool, q: db.New(pool), audit: audit}
}

// ---------------------------------------------------------------------------
// Copia fija de la guía (se guarda en guias_despacho.datos)
// ---------------------------------------------------------------------------

type LineaGuia struct {
	SKU       string `json:"sku"`
	Nombre    string `json:"nombre"`
	Unidad    string `json:"unidad"`
	Cantidad  int32  `json:"cantidad"`
	Precio    int64  `json:"precio"`    // unitario sin IVA (el acordado)
	Valor     int64  `json:"valor"`     // precio × cantidad
	Descuento int64  `json:"descuento"` // la parte del bono que le tocó
	IvaPct    int16  `json:"iva_pct"`
	IVA       int64  `json:"iva"`
	Total     int64  `json:"total"`
}

type DatosGuia struct {
	Sucursal         string    `json:"sucursal"`
	SucursalWhatsApp *string   `json:"sucursal_whatsapp"`
	PedidoID         int64     `json:"pedido_id"`
	PedidoEn         time.Time `json:"pedido_en"`
	FormaPago        *string   `json:"forma_pago"` // contado | credito
	Cliente          struct {
		RazonSocial string  `json:"razon_social"`
		Documento   *string `json:"documento"`
		Telefono    string  `json:"telefono"`
	} `json:"cliente"`
	Entrega struct {
		Direccion    string  `json:"direccion"`
		Municipio    *string `json:"municipio"`
		EnlaceMaps   string  `json:"enlace_maps"`
		ConUbicacion bool    `json:"con_ubicacion"` // false = el enlace busca la dirección
	} `json:"entrega"`
	Lineas  []LineaGuia `json:"lineas"`
	Totales struct {
		Subtotal  int64 `json:"subtotal"` // sin descuento, sin IVA
		Descuento int64 `json:"descuento"`
		IVA       int64 `json:"iva"`
		Total     int64 `json:"total"` // con descuento e IVA
	} `json:"totales"`
}

// EnlaceMaps (D4): con la ubicación del cliente, sus coordenadas; sin ella, la
// búsqueda de la dirección de entrega con el municipio.
func EnlaceMaps(lat, lng pgtype.Numeric, direccion string, municipio, departamento pgtype.Text) (string, bool) {
	if la, err := lat.Float64Value(); err == nil && la.Valid {
		if lo, err := lng.Float64Value(); err == nil && lo.Valid {
			return documento.Ubicacion{Latitud: la.Float64, Longitud: lo.Float64}.EnlaceMaps(), true
		}
	}
	partes := []string{direccion}
	for _, t := range []pgtype.Text{municipio, departamento} {
		if t.Valid {
			partes = append(partes, t.String)
		}
	}
	partes = append(partes, "Colombia")
	return "https://www.google.com/maps/search/?api=1&query=" + url.QueryEscape(strings.Join(partes, ", ")), false
}

func texto(s string) pgtype.Text { return pgtype.Text{String: s, Valid: s != ""} }

func ptrTexto(t pgtype.Text) *string {
	if !t.Valid {
		return nil
	}
	return &t.String
}

func documentoDe(tipo, nit pgtype.Text, dv pgtype.Int2) *string {
	if !nit.Valid {
		return nil
	}
	d := documento.Documento{Tipo: documento.Tipo(tipo.String), Numero: nit.String}
	if dv.Valid {
		v := int(dv.Int16)
		d.DV = &v
	}
	t := d.Texto()
	return &t
}

func NumeroGuia(prefijo string, numero int32) string { return fmt.Sprintf("%s-%04d", prefijo, numero) }

// ---------------------------------------------------------------------------
// Generar
// ---------------------------------------------------------------------------

type DatosDespachador struct {
	Nombre string `json:"despachador_nombre"`
	Cedula string `json:"despachador_cedula"`
	Notas  string `json:"notas"`
}

// alcance: la cuenta de la sesión (o todas, superadmin) y la sucursal visible.
func visible(actor auth.Sesion, proveedorID, sucursalID int64) bool {
	if actor.ProveedorID != nil && *actor.ProveedorID != proveedorID {
		return false
	}
	if actor.ProveedorID == nil && actor.Rol != db.RolUsuarioSuperadmin {
		return false
	}
	_, err := actor.SucursalesVisibles(&sucursalID)
	return err == nil
}

func (s *Service) Generar(ctx context.Context, actor auth.Sesion, subpedidoID int64, in DatosDespachador, m auth.Meta) (Guia, error) {
	if actor.ProveedorID == nil {
		return Guia{}, ErrSoloCuenta
	}
	nombre, err := validacion.Texto("despachador_nombre", in.Nombre, 120, true)
	if err != nil {
		return Guia{}, validacion.Nuevo("despachador_nombre", "Escribe el nombre de quien despacha")
	}
	cedula := strings.Map(func(r rune) rune {
		if r >= '0' && r <= '9' {
			return r
		}
		return -1
	}, in.Cedula)
	if cedula != "" && (len(cedula) < 5 || len(cedula) > 15) {
		return Guia{}, validacion.Nuevo("despachador_cedula", "La cédula debe tener entre 5 y 15 dígitos")
	}
	notas, err := validacion.Texto("notas", in.Notas, 300, false)
	if err != nil {
		return Guia{}, err
	}

	var guiaID int64
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		sp, err := q.SubpedidoParaGuia(ctx, subpedidoID)
		if database.NoEncontrado(err) || (err == nil && !visible(actor, sp.ProveedorID, sp.SucursalID)) {
			return auth.ErrNoEncontrado
		}
		if err != nil {
			return err
		}
		if sp.Estado != db.EstadoPedidoConfirmado {
			return validacion.Nuevo("estado", "Solo se despachan pedidos confirmados")
		}
		if _, err := q.GuiaVigenteDeSubpedido(ctx, subpedidoID); err == nil {
			return ErrYaTieneGuia
		} else if !database.NoEncontrado(err) {
			return err
		}

		filas, err := q.LineasParaGuia(ctx, subpedidoID)
		if err != nil {
			return err
		}
		lineas := make([]pedidos.LineaTotal, len(filas))
		for i, f := range filas {
			lineas[i] = pedidos.LineaTotal{Cantidad: f.Cantidad, IvaPct: f.IvaPct}
			if f.Precio.Valid {
				lineas[i].Precio = &f.Precio.Int64
			}
		}
		t := pedidos.CalcularTotales(lineas, sp.BonoAplicado.Int64)

		d := DatosGuia{
			Sucursal: sp.SucursalNombre, SucursalWhatsApp: ptrTexto(sp.SucursalWhatsapp), PedidoID: sp.PedidoID,
			PedidoEn: sp.PedidoEn.Time, FormaPago: ptrTexto(sp.FormaPago), Lineas: make([]LineaGuia, len(filas)),
		}
		d.Cliente.RazonSocial, d.Cliente.Telefono = sp.RazonSocial, sp.Telefono
		d.Cliente.Documento = documentoDe(sp.TipoDocumento, sp.Nit, sp.Dv)
		d.Entrega.Direccion, d.Entrega.Municipio = sp.DireccionEntrega, ptrTexto(sp.Municipio)
		d.Entrega.EnlaceMaps, d.Entrega.ConUbicacion = EnlaceMaps(sp.Latitud, sp.Longitud, sp.DireccionEntrega, sp.Municipio, sp.Departamento)
		for i, f := range filas {
			l := t.Lineas[i]
			d.Lineas[i] = LineaGuia{
				SKU: f.Sku, Nombre: f.Nombre, Unidad: f.UnidadVenta, Cantidad: f.Cantidad, Precio: f.Precio.Int64,
				Valor: l.Valor, Descuento: l.Descuento, IvaPct: f.IvaPct, IVA: l.IVA, Total: l.Total,
			}
		}
		d.Totales.Subtotal, d.Totales.Descuento, d.Totales.IVA, d.Totales.Total = t.Subtotal, t.Descuento, t.IVA, t.Total
		datos, err := json.Marshal(d)
		if err != nil {
			return err
		}

		numero, err := q.SiguienteConsecutivo(ctx, db.SiguienteConsecutivoParams{SucursalID: sp.SucursalID, Tipo: "guia_despacho"})
		if err != nil {
			return err
		}
		guiaID, err = q.CrearGuia(ctx, db.CrearGuiaParams{
			ProveedorID: sp.ProveedorID, SucursalID: sp.SucursalID, SubpedidoID: sp.ID, Prefijo: sp.PrefijoGuia,
			Numero: numero, DespachadorNombre: nombre, DespachadorCedula: texto(cedula), Datos: datos,
			Notas: texto(notas), CreadoPor: actor.UsuarioID,
		})
		if r, ok := database.ViolacionUnica(err); ok && r == "guias_despacho_vigente_idx" {
			return ErrYaTieneGuia // otra petición la generó al mismo tiempo
		}
		if err != nil {
			return err
		}
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &actor.UsuarioID, ProveedorID: &sp.ProveedorID, Accion: auditoria.GuiaCreada,
			Entidad: "guia_despacho", EntidadID: &guiaID, IP: m.IP, UserAgent: m.UserAgent,
			Datos: map[string]any{"numero": NumeroGuia(sp.PrefijoGuia, numero), "subpedido_id": sp.ID},
		})
		return nil
	})
	if err != nil {
		return Guia{}, err
	}
	return s.Obtener(ctx, actor, guiaID)
}

// ---------------------------------------------------------------------------
// Ver
// ---------------------------------------------------------------------------

type Guia struct {
	ID              int64           `json:"id"`
	Numero          string          `json:"numero"`
	SubpedidoID     int64           `json:"subpedido_id"`
	PedidoID        int64           `json:"pedido_id"`
	SucursalID      int64           `json:"sucursal_id"`
	EstadoPedido    db.EstadoPedido `json:"estado_pedido"`
	Despachador     string          `json:"despachador_nombre"`
	Cedula          *string         `json:"despachador_cedula"`
	Notas           *string         `json:"notas"`
	CreadoEn        time.Time       `json:"creado_en"`
	CreadoPor       string          `json:"creado_por"`
	Anulada         bool            `json:"anulada"`
	MotivoAnulacion *string         `json:"motivo_anulacion"`
	Datos           DatosGuia       `json:"datos"`
}

func desde(g db.ObtenerGuiaRow) (Guia, error) {
	res := Guia{
		ID: g.ID, Numero: NumeroGuia(g.Prefijo, g.Numero), SubpedidoID: g.SubpedidoID, PedidoID: g.PedidoID,
		SucursalID: g.SucursalID, EstadoPedido: g.Estado, Despachador: g.DespachadorNombre,
		Cedula: ptrTexto(g.DespachadorCedula), Notas: ptrTexto(g.Notas), CreadoEn: g.CreadoEn.Time,
		CreadoPor: g.CreadoPorNombre, Anulada: g.AnuladaEn.Valid, MotivoAnulacion: ptrTexto(g.MotivoAnulacion),
	}
	return res, json.Unmarshal(g.Datos, &res.Datos)
}

// Obtener (panel): de la cuenta y una sucursal visible. Sin Clientes (ver), sin
// el documento del cliente; el teléfono sí, porque quien reparte lo necesita.
func (s *Service) Obtener(ctx context.Context, actor auth.Sesion, id int64) (Guia, error) {
	g, err := s.q.ObtenerGuia(ctx, id)
	if database.NoEncontrado(err) || (err == nil && !visible(actor, g.ProveedorID, g.SucursalID)) {
		return Guia{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return Guia{}, err
	}
	res, err := desde(g)
	if !actor.Puede(auth.PermClientesVer) {
		res.Datos.Cliente.Documento = nil
	}
	return res, err
}

// DeCliente (tienda): la ferretería ve sus guías vigentes, con precios.
func (s *Service) DeCliente(ctx context.Context, clienteID, id int64) (Guia, error) {
	g, err := s.q.ObtenerGuia(ctx, id)
	if database.NoEncontrado(err) || (err == nil && (g.ClienteID != clienteID || g.AnuladaEn.Valid)) {
		return Guia{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return Guia{}, err
	}
	return desde(g)
}

// GuiaPublica (D5b): lo necesario para entregar, sin documento ni precios por
// línea. El total a cobrar solo si es de contado.
type GuiaPublica struct {
	Numero           string    `json:"numero"`
	PedidoID         int64     `json:"pedido_id"`
	Sucursal         string    `json:"sucursal"`
	SucursalWhatsApp *string   `json:"sucursal_whatsapp"`
	Despachador      string    `json:"despachador_nombre"`
	Notas            *string   `json:"notas"`
	CreadoEn         time.Time `json:"creado_en"`
	Cliente          struct {
		RazonSocial string `json:"razon_social"`
		Telefono    string `json:"telefono"`
	} `json:"cliente"`
	Entrega struct {
		Direccion    string  `json:"direccion"`
		Municipio    *string `json:"municipio"`
		EnlaceMaps   string  `json:"enlace_maps"`
		ConUbicacion bool    `json:"con_ubicacion"`
	} `json:"entrega"`
	Productos []struct {
		SKU      string `json:"sku"`
		Nombre   string `json:"nombre"`
		Unidad   string `json:"unidad"`
		Cantidad int32  `json:"cantidad"`
	} `json:"productos"`
	CobrarAlEntregar *int64 `json:"cobrar_al_entregar"` // de contado: el total con IVA
	// Cuándo reportó el transportista la entrega (fase 10); null = sin reportar.
	EntregaReportada *time.Time `json:"entrega_reportada"`
}

func (s *Service) Publica(ctx context.Context, token string) (GuiaPublica, error) {
	token = strings.TrimSpace(token)
	if token == "" || len(token) > 100 {
		return GuiaPublica{}, auth.ErrNoEncontrado
	}
	id, err := s.q.GuiaPorEnlace(ctx, auth.HashToken(token))
	if database.NoEncontrado(err) {
		return GuiaPublica{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return GuiaPublica{}, err
	}
	g, err := s.q.ObtenerGuia(ctx, id)
	if err != nil {
		return GuiaPublica{}, err
	}
	full, err := desde(g)
	if err != nil {
		return GuiaPublica{}, err
	}
	d := full.Datos
	res := GuiaPublica{
		Numero: full.Numero, PedidoID: full.PedidoID, Sucursal: d.Sucursal, SucursalWhatsApp: d.SucursalWhatsApp,
		Despachador: full.Despachador, Notas: full.Notas, CreadoEn: full.CreadoEn,
	}
	res.Cliente.RazonSocial, res.Cliente.Telefono = d.Cliente.RazonSocial, d.Cliente.Telefono
	res.Entrega.Direccion, res.Entrega.Municipio = d.Entrega.Direccion, d.Entrega.Municipio
	res.Entrega.EnlaceMaps, res.Entrega.ConUbicacion = d.Entrega.EnlaceMaps, d.Entrega.ConUbicacion
	for _, l := range d.Lineas {
		res.Productos = append(res.Productos, struct {
			SKU      string `json:"sku"`
			Nombre   string `json:"nombre"`
			Unidad   string `json:"unidad"`
			Cantidad int32  `json:"cantidad"`
		}{l.SKU, l.Nombre, l.Unidad, l.Cantidad})
	}
	if d.FormaPago != nil && *d.FormaPago == cartera.Contado {
		total := d.Totales.Total
		res.CobrarAlEntregar = &total
	}
	rep, err := s.q.EntregaReportada(ctx, g.SubpedidoID)
	if err == nil {
		res.EntregaReportada = &rep.CreadoEn.Time
	} else if !database.NoEncontrado(err) {
		return GuiaPublica{}, err
	}
	return res, nil
}

const notaEntregaMaxima = 500

// ReportarEntrega: el transportista, desde el enlace de la guía, sube la foto
// de la entrega. Queda "reportada" hasta que la oficina la confirme al marcar
// entregado (o la rechace); el pedido no cambia de estado (fase 10, D7).
func (s *Service) ReportarEntrega(ctx context.Context, token, foto, nota string, m auth.Meta) error {
	token = strings.TrimSpace(token)
	if token == "" || len(token) > 100 {
		return auth.ErrNoEncontrado
	}
	if foto == "" {
		return validacion.Nuevo("foto", "Toma la foto de la entrega")
	}
	nota, err := validacion.Texto("nota", nota, notaEntregaMaxima, false)
	if err != nil {
		return err
	}
	return database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		id, err := q.GuiaPorEnlace(ctx, auth.HashToken(token))
		if database.NoEncontrado(err) {
			return auth.ErrNoEncontrado
		}
		if err != nil {
			return err
		}
		g, err := q.ObtenerGuia(ctx, id)
		if err != nil {
			return err
		}
		if _, err := q.EntregaReportada(ctx, g.SubpedidoID); err == nil {
			return ErrYaReportada
		} else if !database.NoEncontrado(err) {
			return err
		}
		eid, err := q.CrearEntrega(ctx, db.CrearEntregaParams{
			ProveedorID: g.ProveedorID, SucursalID: g.SucursalID, SubpedidoID: g.SubpedidoID,
			GuiaID: pgtype.Int8{Int64: g.ID, Valid: true}, Foto: pgtype.Text{String: foto, Valid: true},
			Nota: pgtype.Text{String: nota, Valid: nota != ""}, Origen: "enlace", Estado: "reportada",
		})
		if _, dup := database.ViolacionUnica(err); dup {
			return ErrYaReportada
		}
		if err != nil {
			return err
		}
		prov := g.ProveedorID
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			ProveedorID: &prov, Accion: auditoria.EntregaReportada, Entidad: "entrega", EntidadID: &eid,
			IP: m.IP, UserAgent: m.UserAgent, Datos: map[string]any{"subpedido_id": g.SubpedidoID, "guia_id": g.ID},
		})
		return nil
	})
}

// ---------------------------------------------------------------------------
// Anular y compartir
// ---------------------------------------------------------------------------

func (s *Service) Anular(ctx context.Context, actor auth.Sesion, id int64, motivo string, m auth.Meta) (Guia, error) {
	if actor.ProveedorID == nil {
		return Guia{}, ErrSoloCuenta
	}
	motivo, err := validacion.Texto("motivo", motivo, 300, true)
	if err != nil {
		return Guia{}, validacion.Nuevo("motivo", "Escribe por qué anulas la guía")
	}
	if _, err := s.Obtener(ctx, actor, id); err != nil {
		return Guia{}, err
	}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		n, err := q.AnularGuia(ctx, db.AnularGuiaParams{ID: id, UsuarioID: pgtype.Int8{Int64: actor.UsuarioID, Valid: true}, Motivo: texto(motivo)})
		if err != nil {
			return err
		}
		if n == 0 {
			return ErrGuiaAnulada
		}
		if err := q.AnularEnlacesGuia(ctx, id); err != nil {
			return err
		}
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &actor.UsuarioID, ProveedorID: actor.ProveedorID, Accion: auditoria.GuiaAnulada,
			Entidad: "guia_despacho", EntidadID: &id, IP: m.IP, UserAgent: m.UserAgent, Datos: map[string]any{"motivo": motivo},
		})
		return nil
	})
	if err != nil {
		return Guia{}, err
	}
	return s.Obtener(ctx, actor, id)
}

type Enlace struct {
	Token   string    `json:"token"` // se ve una sola vez: el panel arma {tienda}/guia/{token}
	VenceEn time.Time `json:"vence_en"`
}

// Compartir genera el enlace externo (anula el anterior).
func (s *Service) Compartir(ctx context.Context, actor auth.Sesion, id int64, m auth.Meta) (Enlace, error) {
	if actor.ProveedorID == nil {
		return Enlace{}, ErrSoloCuenta
	}
	g, err := s.Obtener(ctx, actor, id)
	if err != nil {
		return Enlace{}, err
	}
	if g.Anulada {
		return Enlace{}, ErrGuiaAnulada
	}
	if g.EstadoPedido != db.EstadoPedidoConfirmado {
		return Enlace{}, validacion.Nuevo("estado", "El pedido ya no está por entregar")
	}
	token, hash, err := auth.NuevoToken()
	if err != nil {
		return Enlace{}, err
	}
	vence := time.Now().Add(VigenciaEnlace)
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		if err := q.AnularEnlacesGuia(ctx, id); err != nil {
			return err
		}
		if err := q.CrearEnlaceGuia(ctx, db.CrearEnlaceGuiaParams{
			GuiaID: id, TokenHash: hash, VenceEn: pgtype.Timestamptz{Time: vence, Valid: true}, CreadoPor: actor.UsuarioID,
		}); err != nil {
			return err
		}
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &actor.UsuarioID, ProveedorID: actor.ProveedorID, Accion: auditoria.GuiaCompartida,
			Entidad: "guia_despacho", EntidadID: &id, IP: m.IP, UserAgent: m.UserAgent,
		})
		return nil
	})
	if err != nil {
		return Enlace{}, err
	}
	return Enlace{Token: token, VenceEn: vence}, nil
}

// ---------------------------------------------------------------------------
// Despachos: lo confirmado sin entregar
// ---------------------------------------------------------------------------

type ResumenGuia struct {
	ID       int64     `json:"id"`
	Numero   string    `json:"numero"`
	CreadoEn time.Time `json:"creado_en"`
}

type Despacho struct {
	SubpedidoID  int64        `json:"subpedido_id"`
	PedidoID     int64        `json:"pedido_id"`
	Sucursal     string       `json:"sucursal"`
	ClienteID    int64        `json:"cliente_id"`
	Cliente      string       `json:"cliente"`
	Telefono     string       `json:"telefono"`
	Direccion    string       `json:"direccion"`
	Municipio    *string      `json:"municipio"`
	EnlaceMaps   string       `json:"enlace_maps"`
	ConUbicacion bool         `json:"con_ubicacion"`
	FormaPago    *string      `json:"forma_pago"`
	Total        int64        `json:"total"`
	ConfirmadoEn *time.Time   `json:"confirmado_en"`
	Dias         int          `json:"dias"` // desde la confirmación
	Guia         *ResumenGuia `json:"guia"`
	// La entrega que reportó el transportista y falta confirmar (fase 10).
	EntregaReportadaEn *time.Time `json:"entrega_reportada_en"`
}

func (s *Service) Despachos(ctx context.Context, actor auth.Sesion, sucursal *int64, conGuia *bool) ([]Despacho, error) {
	prov := pgtype.Int8{}
	if actor.ProveedorID != nil {
		prov = pgtype.Int8{Int64: *actor.ProveedorID, Valid: true}
	} else if actor.Rol != db.RolUsuarioSuperadmin {
		return nil, auth.ErrNoEncontrado
	}
	sucs, err := actor.SucursalesVisibles(sucursal)
	if err != nil {
		return []Despacho{}, nil
	}
	filtro := pgtype.Bool{}
	if conGuia != nil {
		filtro = pgtype.Bool{Bool: *conGuia, Valid: true}
	}
	filas, err := s.q.ListarDespachos(ctx, db.ListarDespachosParams{ProveedorID: prov, SucursalIds: sucs, ConGuia: filtro})
	if err != nil {
		return nil, err
	}
	res := make([]Despacho, len(filas))
	if len(filas) == 0 {
		return res, nil
	}
	ids := make([]int64, len(filas))
	for i, f := range filas {
		ids[i] = f.ID
	}
	lineas, err := s.q.LineasDeSubpedidos(ctx, ids)
	if err != nil {
		return nil, err
	}
	porSub := map[int64][]pedidos.LineaTotal{}
	for _, l := range lineas {
		lt := pedidos.LineaTotal{Cantidad: l.Cantidad, IvaPct: l.IvaPct}
		if l.Precio.Valid {
			p := l.Precio.Int64
			lt.Precio = &p
		}
		porSub[l.PedidoProveedorID] = append(porSub[l.PedidoProveedorID], lt)
	}
	hoy := cartera.Hoy()
	for i, f := range filas {
		enlace, conUbicacion := EnlaceMaps(f.Latitud, f.Longitud, f.DireccionEntrega, f.Municipio, f.Departamento)
		d := Despacho{
			SubpedidoID: f.ID, PedidoID: f.PedidoID, Sucursal: f.SucursalNombre, ClienteID: f.ClienteID,
			Cliente: f.RazonSocial, Telefono: f.Telefono, Direccion: f.DireccionEntrega, Municipio: ptrTexto(f.Municipio),
			EnlaceMaps: enlace, ConUbicacion: conUbicacion, FormaPago: ptrTexto(f.FormaPago),
			Total: pedidos.CalcularTotales(porSub[f.ID], f.BonoAplicado.Int64).Total,
		}
		if f.ConfirmadoEn.Valid {
			t := f.ConfirmadoEn.Time
			d.ConfirmadoEn = &t
			d.Dias = int(hoy.Sub(cartera.Dia(t)).Hours() / 24)
		}
		if f.EntregaID.Valid {
			t := f.EntregaReportadaEn.Time
			d.EntregaReportadaEn = &t
		}
		if f.GuiaID.Valid {
			d.Guia = &ResumenGuia{ID: f.GuiaID.Int64, Numero: NumeroGuia(f.GuiaPrefijo.String, f.GuiaNumero.Int32), CreadoEn: f.GuiaEn.Time}
		}
		res[i] = d
	}
	return res, nil
}
