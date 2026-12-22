package facturacion

// Compras y documento soporte (fase 8, docs/plan-fase8-9-compras-informes.md).
//
// Una compra registra lo que la distribuidora le compra a un tercero. La
// mercancía entra al inventario con su costo y el pago de contado sale como un
// egreso, todo al registrarla (D3). Si el vendedor no factura, la compra emite
// un documento soporte en Factus por el mismo camino de las facturas (D1); si
// se rechaza y se descarta, la compra se revierte.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/caja"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/facturacion/factus"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/documento"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/fecha"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
	"github.com/sebasBetancourt/marketplace/api/internal/stock"
	"github.com/sebasBetancourt/marketplace/api/internal/sucursales"
)

const (
	SoporteFacturaProveedor = "factura_proveedor"
	SoporteDocumento        = "documento_soporte"

	categoriaMercancia = "Compras de mercancía"
	maxRetenciones     = 3
)

var (
	ErrCompraAnulada    = errors.New("la compra ya está anulada")
	ErrCompraConSoporte = errors.New("la compra tiene un documento soporte ante la DIAN")
)

// ---------------------------------------------------------------------------
// Retenciones (respuesta 2: se eligen al crear la compra)
// ---------------------------------------------------------------------------

// Retencion: código DIAN (05 ReteIVA, 06 ReteRenta, 07 ReteICA) y tarifa en
// centésimas de punto (350 = 3,50 %). Se aplica a todas las líneas.
type Retencion struct {
	Codigo string `json:"codigo"`
	Tarifa int32  `json:"tarifa"`
}

func validarRetenciones(rs []Retencion) error {
	if len(rs) > maxRetenciones {
		return validacion.Nuevo("retenciones", "Una compra lleva como máximo tres retenciones: fuente, IVA e ICA")
	}
	vistos := map[string]bool{}
	for _, r := range rs {
		if r.Codigo != factus.ReteIVA && r.Codigo != factus.ReteRenta && r.Codigo != factus.ReteICA {
			return validacion.Nuevo("retenciones", "Elige la retención: en la fuente, de IVA o de ICA")
		}
		if vistos[r.Codigo] {
			return validacion.Nuevo("retenciones", "Cada retención va una sola vez")
		}
		vistos[r.Codigo] = true
		if r.Tarifa <= 0 || r.Tarifa > 10_000 {
			return validacion.Nuevo("retenciones", "La tarifa de la retención va entre 0,01 % y 100 %")
		}
	}
	return nil
}

// retener calcula lo retenido de una línea: ReteIVA sobre su IVA, las demás
// sobre la base; redondeado a la mitad hacia arriba.
func (l *linea) retener(rs []Retencion) {
	l.Retenciones = 0
	for _, r := range rs {
		base := l.Base
		if r.Codigo == factus.ReteIVA {
			base = l.IVA
		}
		l.Retenciones += (base*int64(r.Tarifa) + 5_000) / 10_000
	}
}

// ---------------------------------------------------------------------------
// Terceros (D6)
// ---------------------------------------------------------------------------

type Tercero struct {
	ID              int64     `json:"id"`
	TipoPersona     string    `json:"tipo_persona"`
	TipoDocumento   string    `json:"tipo_documento"`
	Numero          string    `json:"numero"`
	DV              *int16    `json:"dv"`
	RazonSocial     string    `json:"razon_social"`
	NombreComercial *string   `json:"nombre_comercial"`
	Direccion       string    `json:"direccion"`
	MunicipioCodigo *string   `json:"municipio_codigo"`
	Municipio       *string   `json:"municipio"`
	Email           *string   `json:"email"`
	Telefono        *string   `json:"telefono"`
	ResponsableIVA  bool      `json:"responsable_iva"`
	Activo          bool      `json:"activo"`
	CreadoEn        time.Time `json:"creado_en,omitzero"`
}

type DatosTercero struct {
	TipoPersona     string `json:"tipo_persona"`
	TipoDocumento   string `json:"tipo_documento"`
	Numero          string `json:"numero"`
	DV              *int   `json:"dv"`
	RazonSocial     string `json:"razon_social"`
	NombreComercial string `json:"nombre_comercial"`
	Direccion       string `json:"direccion"`
	MunicipioCodigo string `json:"municipio_codigo"`
	Email           string `json:"email"`
	Telefono        string `json:"telefono"`
	ResponsableIVA  bool   `json:"responsable_iva"`
	Activo          *bool  `json:"activo"`
}

type terceroValido struct {
	persona, tipoDoc, numero, razon, comercial, direccion, municipio, email, telefono string
	dv                                                                                pgtype.Int2
}

func (s *Service) validarTercero(ctx context.Context, q *db.Queries, in DatosTercero) (terceroValido, error) {
	var v terceroValido
	if in.TipoPersona != "juridica" && in.TipoPersona != "natural" {
		return v, validacion.Nuevo("tipo_persona", "Elige si es persona natural o jurídica")
	}
	doc, err := documento.Normalizar(documento.Tipo(in.TipoDocumento), in.Numero, in.DV, "numero")
	if err != nil {
		return v, err
	}
	if doc.DV != nil {
		v.dv = pgtype.Int2{Int16: int16(*doc.DV), Valid: true}
	} else if doc.Tipo == documento.NIT {
		dv, _ := documento.DigitoVerificacion(doc.Numero)
		v.dv = pgtype.Int2{Int16: int16(dv), Valid: true}
	}
	v.persona, v.tipoDoc, v.numero = in.TipoPersona, string(doc.Tipo), doc.Numero
	if v.razon, err = validacion.Texto("razon_social", in.RazonSocial, 200, true); err != nil {
		return v, validacion.Nuevo("razon_social", "Escribe el nombre o la razón social")
	}
	if v.comercial, err = validacion.Texto("nombre_comercial", in.NombreComercial, 200, false); err != nil {
		return v, err
	}
	// Factus pide la dirección del vendedor en el documento soporte.
	if v.direccion, err = validacion.Texto("direccion", in.Direccion, 200, true); err != nil {
		return v, validacion.Nuevo("direccion", "Escribe la dirección")
	}
	if in.MunicipioCodigo != "" {
		if _, err := q.ObtenerMunicipio(ctx, in.MunicipioCodigo); database.NoEncontrado(err) {
			return v, validacion.Nuevo("municipio_codigo", "Elige un municipio de la lista")
		} else if err != nil {
			return v, err
		}
		v.municipio = in.MunicipioCodigo
	}
	if v.email, err = validacion.Texto("email", strings.ToLower(in.Email), 200, false); err != nil {
		return v, err
	}
	if v.email != "" && (!strings.Contains(v.email, "@") || strings.ContainsAny(v.email, " \t\n")) {
		return v, validacion.Nuevo("email", "Email inválido")
	}
	if tel := strings.TrimSpace(in.Telefono); tel != "" {
		if s.tel == nil {
			return v, validacion.Nuevo("telefono", "Teléfono inválido")
		}
		if v.telefono, err = s.tel(tel); err != nil {
			return v, validacion.Nuevo("telefono", "Teléfono inválido")
		}
	}
	return v, nil
}

func terceroDeFila(t db.ObtenerTerceroRow) Tercero {
	res := Tercero{
		ID: t.ID, TipoPersona: t.TipoPersona, TipoDocumento: t.TipoDocumento, Numero: t.Numero, RazonSocial: t.RazonSocial,
		NombreComercial: ptrTexto(t.NombreComercial), Direccion: t.Direccion, MunicipioCodigo: ptrTexto(t.MunicipioCodigo),
		Municipio: ptrTexto(t.Municipio), Email: ptrTexto(t.Email), Telefono: ptrTexto(t.Telefono),
		ResponsableIVA: t.ResponsableIva, Activo: t.Activo, CreadoEn: t.CreadoEn.Time,
	}
	if t.Dv.Valid {
		res.DV = &t.Dv.Int16
	}
	return res
}

func errorTerceroDuplicado(err error) error {
	if _, ok := database.ViolacionUnica(err); ok {
		return validacion.Nuevo("numero", "Ya hay un tercero con ese documento")
	}
	return err
}

func (s *Service) Terceros(ctx context.Context, actor auth.Sesion, q string, soloActivos bool, pagina int32) ([]Tercero, int32, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return nil, 0, err
	}
	activo := pgtype.Bool{}
	if soloActivos {
		activo = pgtype.Bool{Bool: true, Valid: true}
	}
	pagina = max(pagina, 1)
	filas, err := s.q.ListarTerceros(ctx, db.ListarTercerosParams{
		ProveedorID: prov, Activo: activo, Q: texto(validacion.EscaparLike(strings.TrimSpace(q))),
		Limite: porPagina, Desplazamiento: (pagina - 1) * porPagina,
	})
	if err != nil {
		return nil, 0, err
	}
	res := make([]Tercero, 0, len(filas))
	total := int32(0)
	for _, f := range filas {
		total = f.TotalFilas
		res = append(res, terceroDeFila(db.ObtenerTerceroRow{
			ID: f.ID, TipoPersona: f.TipoPersona, TipoDocumento: f.TipoDocumento, Numero: f.Numero, Dv: f.Dv,
			RazonSocial: f.RazonSocial, NombreComercial: f.NombreComercial, Direccion: f.Direccion,
			MunicipioCodigo: f.MunicipioCodigo, Municipio: f.Municipio, Email: f.Email, Telefono: f.Telefono,
			ResponsableIva: f.ResponsableIva, Activo: f.Activo,
		}))
	}
	return res, total, nil
}

func (s *Service) Tercero(ctx context.Context, actor auth.Sesion, id int64) (Tercero, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return Tercero{}, err
	}
	t, err := s.q.ObtenerTercero(ctx, db.ObtenerTerceroParams{ID: id, ProveedorID: prov})
	if database.NoEncontrado(err) {
		return Tercero{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return Tercero{}, err
	}
	return terceroDeFila(t), nil
}

func (s *Service) CrearTercero(ctx context.Context, actor auth.Sesion, in DatosTercero, m auth.Meta) (Tercero, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return Tercero{}, err
	}
	var id int64
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		v, err := s.validarTercero(ctx, q, in)
		if err != nil {
			return err
		}
		id, err = q.CrearTercero(ctx, db.CrearTerceroParams{
			ProveedorID: prov, TipoPersona: v.persona, TipoDocumento: v.tipoDoc, Numero: v.numero, Dv: v.dv,
			RazonSocial: v.razon, NombreComercial: texto(v.comercial), Direccion: v.direccion,
			MunicipioCodigo: texto(v.municipio), Email: texto(v.email), Telefono: texto(v.telefono),
			ResponsableIva: in.ResponsableIVA, CreadoPor: actor.UsuarioID,
		})
		if err != nil {
			return errorTerceroDuplicado(err)
		}
		s.evento(ctx, q, actor.UsuarioID, prov, auditoria.TerceroCreado, "tercero", id, m, map[string]any{"documento": v.numero})
		return nil
	})
	if err != nil {
		return Tercero{}, err
	}
	return s.Tercero(ctx, actor, id)
}

func (s *Service) EditarTercero(ctx context.Context, actor auth.Sesion, id int64, in DatosTercero, m auth.Meta) (Tercero, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return Tercero{}, err
	}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		v, err := s.validarTercero(ctx, q, in)
		if err != nil {
			return err
		}
		activo := true
		if in.Activo != nil {
			activo = *in.Activo
		}
		n, err := q.EditarTercero(ctx, db.EditarTerceroParams{
			ID: id, ProveedorID: prov, TipoPersona: v.persona, TipoDocumento: v.tipoDoc, Numero: v.numero, Dv: v.dv,
			RazonSocial: v.razon, NombreComercial: texto(v.comercial), Direccion: v.direccion,
			MunicipioCodigo: texto(v.municipio), Email: texto(v.email), Telefono: texto(v.telefono),
			ResponsableIva: in.ResponsableIVA, Activo: activo,
		})
		if err != nil {
			return errorTerceroDuplicado(err)
		}
		if n == 0 {
			return auth.ErrNoEncontrado
		}
		s.evento(ctx, q, actor.UsuarioID, prov, auditoria.TerceroEditado, "tercero", id, m, map[string]any{"documento": v.numero})
		return nil
	})
	if err != nil {
		return Tercero{}, err
	}
	return s.Tercero(ctx, actor, id)
}

// terceroDe copia los datos del vendedor para el documento soporte y dice cuáles faltan.
func terceroDe(ctx context.Context, q *db.Queries, id int64) (ClienteFactura, []string, error) {
	t, err := q.TerceroDeDocumento(ctx, id)
	if err != nil {
		return ClienteFactura{}, nil, err
	}
	c := ClienteFactura{
		ID: t.ID, RazonSocial: t.RazonSocial, TipoDocumento: t.TipoDocumento, Numero: t.Numero, Persona: t.TipoPersona,
		Direccion: t.Direccion, Telefono: t.Telefono.String, Email: t.Email.String, Municipio: t.MunicipioCodigo.String,
		Tributo: "ZZ", Responsabilidades: []string{"R-99-PN"},
	}
	if t.Dv.Valid {
		c.DV = strconv.Itoa(int(t.Dv.Int16))
	}
	var faltan []string
	if c.Municipio == "" {
		faltan = append(faltan, "municipio")
	}
	return c, faltan, nil
}

func errorFaltanTercero(faltan []string) error {
	return validacion.Nuevof("tercero", "Al vendedor le faltan datos para el documento soporte: %s. Complétalos en su ficha.", unir(faltan))
}

// ---------------------------------------------------------------------------
// Registrar una compra
// ---------------------------------------------------------------------------

type LineaCompra struct {
	ProductoID  *int64 `json:"producto_id"`  // mercancía
	CategoriaID *int64 `json:"categoria_id"` // gasto o servicio
	Nombre      string `json:"nombre"`       // gasto: el concepto
	Deducible   *bool  `json:"deducible"`    // gasto (por defecto, sí)
	Cantidad    int32  `json:"cantidad"`
	Precio      int64  `json:"precio"` // unitario, sin IVA (el costo)
	IvaPct      *int16 `json:"iva_pct"`
}

type NuevaCompra struct {
	SucursalID       *int64        `json:"sucursal_id"`
	TerceroID        int64         `json:"tercero_id"`
	Fecha            string        `json:"fecha"` // AAAA-MM-DD; por defecto, hoy
	Soporte          string        `json:"soporte"`
	NumeroFactura    string        `json:"numero_factura_proveedor"`
	Lineas           []LineaCompra `json:"lineas"`
	Retenciones      []Retencion   `json:"retenciones"`
	Medio            string        `json:"medio"`
	CuentaBancariaID *int64        `json:"cuenta_bancaria_id"`
	Observacion      string        `json:"observacion"`
}

type lineaCompra struct {
	linea
	CategoriaID *int64
	Deducible   bool
	Costo       int64 // = Precio, el costo unitario sin IVA
	// Mercancía: el producto bloqueado (para el costo promedio).
	Stock         int32
	CostoPromedio pgtype.Int8
}

type compraPreparada struct {
	prov, sucursal int64
	fecha          time.Time
	tercero        db.ObtenerTerceroRow
	lineas         []lineaCompra
	obs, numero    string
	categorias     map[int64]string
}

func (p compraPreparada) totales() totales {
	ls := make([]linea, len(p.lineas))
	for i, l := range p.lineas {
		ls[i] = l.linea
	}
	return sumar(ls)
}

func (s *Service) prepararCompra(ctx context.Context, q *db.Queries, actor auth.Sesion, in NuevaCompra) (compraPreparada, error) {
	var p compraPreparada
	var err error
	if p.prov, err = cuentaDe(actor); err != nil {
		return p, err
	}
	if p.sucursal, err = sucursales.Resolver(ctx, q, actor, in.SucursalID); err != nil {
		return p, err
	}
	p.fecha = fecha.Hoy()
	if in.Fecha != "" {
		f, err := time.Parse(time.DateOnly, in.Fecha)
		if err != nil {
			return p, validacion.Nuevo("fecha", "Fecha inválida")
		}
		if f.After(p.fecha) || f.Before(p.fecha.AddDate(0, 0, -60)) {
			return p, validacion.Nuevo("fecha", "La fecha va entre hace 60 días y hoy")
		}
		p.fecha = f
	}
	if in.Soporte != SoporteFacturaProveedor && in.Soporte != SoporteDocumento {
		return p, validacion.Nuevo("soporte", "Elige el soporte: factura del proveedor o documento soporte")
	}
	if in.Soporte == SoporteDocumento && in.Fecha != "" && !p.fecha.Equal(fecha.Hoy()) {
		// La DIAN fecha el documento soporte el día en que se transmite.
		return p, validacion.Nuevo("fecha", "El documento soporte se emite con la fecha de hoy")
	}
	if in.Soporte == SoporteFacturaProveedor {
		if p.numero, err = validacion.Texto("numero_factura_proveedor", in.NumeroFactura, 60, true); err != nil {
			return p, validacion.Nuevo("numero_factura_proveedor", "Escribe el número de la factura del proveedor")
		}
	}
	if p.obs, err = validacion.Texto("observacion", in.Observacion, maxObservacion, false); err != nil {
		return p, err
	}
	if err := validarRetenciones(in.Retenciones); err != nil {
		return p, err
	}
	p.tercero, err = q.ObtenerTercero(ctx, db.ObtenerTerceroParams{ID: in.TerceroID, ProveedorID: p.prov})
	if database.NoEncontrado(err) || (err == nil && !p.tercero.Activo) {
		return p, validacion.Nuevo("tercero_id", "Elige a quién le compraste (o regístralo)")
	}
	if err != nil {
		return p, err
	}
	if len(in.Lineas) == 0 {
		return p, validacion.Nuevo("lineas", "Agrega lo que compraste")
	}
	if len(in.Lineas) > maxLineas {
		return p, validacion.Nuevof("lineas", "Una compra tiene como máximo %d líneas", maxLineas)
	}
	var productosIDs, categoriasIDs []int64
	for _, l := range in.Lineas {
		if (l.ProductoID == nil) == (l.CategoriaID == nil) {
			return p, validacion.Nuevo("lineas", "Cada línea es un producto o un gasto con su categoría")
		}
		if l.ProductoID != nil {
			if slices.Contains(productosIDs, *l.ProductoID) {
				return p, validacion.Nuevo("lineas", "Un producto aparece dos veces: suma las cantidades")
			}
			productosIDs = append(productosIDs, *l.ProductoID)
		} else if !slices.Contains(categoriasIDs, *l.CategoriaID) {
			categoriasIDs = append(categoriasIDs, *l.CategoriaID)
		}
	}
	productos := map[int64]db.ProductosParaCompraRow{}
	if len(productosIDs) > 0 {
		filas, err := q.ProductosParaCompra(ctx, db.ProductosParaCompraParams{Ids: productosIDs, SucursalID: p.sucursal, ProveedorID: p.prov})
		if err != nil {
			return p, err
		}
		for _, f := range filas {
			productos[f.ID] = f
		}
	}
	p.categorias = map[int64]string{}
	if len(categoriasIDs) > 0 {
		filas, err := q.CategoriasDeCompra(ctx, db.CategoriasDeCompraParams{Ids: categoriasIDs, ProveedorID: p.prov})
		if err != nil {
			return p, err
		}
		for _, f := range filas {
			p.categorias[f.ID] = f.Nombre
		}
	}
	for _, li := range in.Lineas {
		if li.Cantidad <= 0 || li.Cantidad > maxCantidad {
			return p, validacion.Nuevo("lineas", "Revisa las cantidades")
		}
		if li.Precio < 0 || li.Precio > precioMaximo {
			return p, validacion.Nuevo("lineas", "Revisa los costos")
		}
		iva := int16(0)
		if li.IvaPct != nil {
			iva = *li.IvaPct
		}
		if iva != 0 && iva != 5 && iva != 19 {
			return p, validacion.Nuevo("lineas", "El IVA es 0, 5 o 19 %")
		}
		l := lineaCompra{linea: linea{Cantidad: li.Cantidad, Precio: li.Precio, IvaPct: iva}, Costo: li.Precio, Deducible: true}
		if li.ProductoID != nil {
			pr, ok := productos[*li.ProductoID]
			if !ok {
				return p, validacion.Nuevo("lineas", "Un producto no existe, está inactivo o es de otra sucursal")
			}
			l.ProductoID, l.Codigo, l.Nombre, l.Unidad = ptr(pr.ID), pr.Sku, pr.Nombre, pr.UnidadDian
			l.Stock, l.CostoPromedio = pr.Stock, pr.CostoPromedio
		} else {
			if _, ok := p.categorias[*li.CategoriaID]; !ok {
				return p, validacion.Nuevo("lineas", "Elige una categoría de egreso activa")
			}
			nombre, err := validacion.Texto("lineas", li.Nombre, 200, true)
			if err != nil {
				return p, validacion.Nuevo("lineas", "Cada gasto necesita su concepto")
			}
			l.CategoriaID, l.Codigo, l.Nombre, l.Unidad = li.CategoriaID, "GASTO", nombre, "94"
			if li.Deducible != nil {
				l.Deducible = *li.Deducible
			}
		}
		l.calcular()
		l.retener(in.Retenciones)
		p.lineas = append(p.lineas, l)
	}
	t := p.totales()
	if t.Total <= 0 {
		return p, validacion.Nuevo("lineas", "El total de la compra debe ser mayor que cero")
	}
	if t.Retenciones >= t.Total {
		return p, validacion.Nuevo("retenciones", "Las retenciones no pueden ser iguales o mayores que el total")
	}
	return p, nil
}

// CompraPrevia: lo que se va a registrar (y emitir), sin guardar nada.
type CompraPrevia struct {
	Tercero     string       `json:"tercero"`
	Faltan      []string     `json:"faltan"` // datos del vendedor que pide el documento soporte
	Ambiente    *string      `json:"ambiente"`
	Lineas      []LineaVista `json:"lineas"`
	Subtotal    int64        `json:"subtotal"`
	IVA         int64        `json:"iva"`
	Total       int64        `json:"total"`
	Retenciones int64        `json:"retenciones"`
	Pagado      int64        `json:"pagado"` // total menos retenciones: lo que sale de la caja
}

func (s *Service) VistaPreviaCompra(ctx context.Context, actor auth.Sesion, in NuevaCompra) (CompraPrevia, error) {
	var res CompraPrevia
	err := database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		p, err := s.prepararCompra(ctx, q, actor, in)
		if err != nil {
			return err
		}
		t := p.totales()
		res = CompraPrevia{Tercero: p.tercero.RazonSocial, Faltan: []string{}, Lineas: []LineaVista{}, Subtotal: t.Subtotal,
			IVA: t.IVA, Total: t.Total, Retenciones: t.Retenciones, Pagado: t.Total - t.Retenciones}
		for _, l := range p.lineas {
			res.Lineas = append(res.Lineas, LineaVista{l.Codigo, l.Nombre, l.Unidad, l.Cantidad, l.Precio, l.Descuento, l.IvaPct, l.Total})
		}
		if in.Soporte == SoporteDocumento {
			e, err := emisor(ctx, q, p.sucursal, factus.DocumentoSoporte)
			if err != nil {
				return err
			}
			res.Ambiente = &e.Ambiente.String
			if _, faltan, err := terceroDe(ctx, q, p.tercero.ID); err != nil {
				return err
			} else if faltan != nil {
				res.Faltan = faltan
			}
		}
		return errVistaPrevia
	})
	if errors.Is(err, errVistaPrevia) {
		return res, nil
	}
	return res, err
}

// RegistrarCompra guarda la compra, mete la mercancía al inventario, saca el
// pago como egreso y, si es documento soporte, lo emite (D3, D4).
func (s *Service) RegistrarCompra(ctx context.Context, actor auth.Sesion, in NuevaCompra, adjunto string, m auth.Meta) (Compra, error) {
	if in.Soporte == SoporteDocumento && adjunto != "" {
		return Compra{}, validacion.Nuevo("soporte", "El documento soporte lo genera el sistema: no se adjunta archivo")
	}
	switch {
	case in.Medio == caja.Efectivo && in.CuentaBancariaID != nil:
		return Compra{}, validacion.Nuevo("cuenta_bancaria_id", "En efectivo no lleva cuenta bancaria")
	case in.Medio == caja.Transferencia && in.CuentaBancariaID == nil:
		return Compra{}, validacion.Nuevo("cuenta_bancaria_id", "Elige la cuenta de la que salió el pago")
	case in.Medio != caja.Efectivo && in.Medio != caja.Transferencia:
		return Compra{}, validacion.Nuevo("medio", "Elige cómo pagaste: efectivo o transferencia")
	}
	var compraID, docID int64
	err := database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		p, err := s.prepararCompra(ctx, q, actor, in)
		if err != nil {
			return err
		}
		t := p.totales()
		var e db.EmisorDeSucursalRow
		var tercero ClienteFactura
		if in.Soporte == SoporteDocumento {
			if e, err = emisor(ctx, q, p.sucursal, factus.DocumentoSoporte); err != nil {
				return err
			}
			var faltan []string
			if tercero, faltan, err = terceroDe(ctx, q, p.tercero.ID); err != nil {
				return err
			}
			if len(faltan) > 0 {
				return errorFaltanTercero(faltan)
			}
		}
		rets := in.Retenciones
		if rets == nil {
			rets = []Retencion{}
		}
		retJSON, _ := json.Marshal(rets)
		params := db.CrearCompraParams{
			ProveedorID: p.prov, SucursalID: p.sucursal, TerceroID: p.tercero.ID, Fecha: pgtype.Date{Time: p.fecha, Valid: true},
			Soporte: in.Soporte, NumeroFacturaProveedor: texto(p.numero), Adjunto: texto(adjunto), Medio: in.Medio,
			CuentaBancariaID: opcional(in.CuentaBancariaID), Retenciones: retJSON, Subtotal: t.Subtotal, Descuento: t.Descuento,
			Iva: t.IVA, TotalRetenciones: t.Retenciones, Total: t.Total, Observacion: texto(p.obs), CreadoPor: actor.UsuarioID,
		}
		if compraID, err = q.CrearCompra(ctx, params); err != nil {
			return err
		}
		for _, l := range p.lineas {
			if _, err := q.CrearDetalleCompra(ctx, db.CrearDetalleCompraParams{
				CompraID: compraID, ProductoID: opcional(l.ProductoID), CategoriaID: opcional(l.CategoriaID), Deducible: l.Deducible,
				Codigo: l.Codigo, Nombre: l.Nombre, UnidadDian: l.Unidad, Cantidad: l.Cantidad, Precio: l.Precio, IvaPct: l.IvaPct,
				Base: l.Base, Iva: l.IVA, Retenciones: l.Retenciones, Total: l.Total,
			}); err != nil {
				return err
			}
			if l.ProductoID != nil {
				if err := entrarMercancia(ctx, q, l, actor.UsuarioID, compraID); err != nil {
					return err
				}
			}
		}
		if err := s.egresoDeCompra(ctx, q, p, compraID, in, t, actor.UsuarioID); err != nil {
			return err
		}
		if in.Soporte == SoporteDocumento {
			lineas := make([]linea, len(p.lineas))
			for i, l := range p.lineas {
				lineas[i] = l.linea
			}
			if docID, _, err = crearDoc(ctx, q, nuevoDoc{
				ProveedorID: p.prov, SucursalID: p.sucursal, Emisor: e, Tipo: factus.DocumentoSoporte, Origen: "compra",
				Cliente: tercero, FormaPago: "contado", Pagos: []pagoDoc{{Medio: in.Medio, Valor: t.Total}},
				Observacion: p.obs, Lineas: lineas, UsuarioID: actor.UsuarioID,
				TerceroID: &p.tercero.ID, CompraID: &compraID, Retenciones: in.Retenciones,
			}); err != nil {
				return err
			}
			if err := q.FijarDocumentoCompra(ctx, db.FijarDocumentoCompraParams{ID: compraID, DocumentoID: pgtype.Int8{Int64: docID, Valid: true}}); err != nil {
				return err
			}
			s.evento(ctx, q, actor.UsuarioID, p.prov, auditoria.DocumentoEmitido, "documento_electronico", docID, m, map[string]any{
				"tipo": factus.DocumentoSoporte, "total": t.Total, "ambiente": e.Ambiente.String,
			})
		}
		s.evento(ctx, q, actor.UsuarioID, p.prov, auditoria.CompraRegistrada, "compra", compraID, m, map[string]any{
			"soporte": in.Soporte, "total": t.Total, "retenciones": t.Retenciones, "tercero": p.tercero.ID,
		})
		return nil
	})
	if err != nil {
		return Compra{}, err
	}
	if docID > 0 {
		s.Enviar(ctx, docID)
	}
	return s.Compra(ctx, actor, compraID)
}

// entrarMercancia: la entrada por compra, con su costo y el promedio ponderado.
func entrarMercancia(ctx context.Context, q *db.Queries, l lineaCompra, usuario, compra int64) error {
	producto, cantidad, costo := *l.ProductoID, l.Cantidad, l.Costo
	var prom *int64
	if l.CostoPromedio.Valid {
		prom = &l.CostoPromedio.Int64
	}
	nuevo := pgtype.Int8{Int64: stock.PromedioPonderado(l.Stock, prom, cantidad, costo), Valid: true}
	quedan, err := q.EntrarStockCompra(ctx, db.EntrarStockCompraParams{ID: producto, Cantidad: cantidad, CostoPromedio: nuevo})
	if err != nil {
		return err
	}
	return q.CrearMovimientoStockCompra(ctx, db.CrearMovimientoStockCompraParams{
		ProductoID: producto, Cantidad: cantidad, Motivo: db.MotivoMovimientoStockIngreso, UsuarioID: usuario,
		Nota: texto(fmt.Sprintf("Compra %d", compra)), CostoUnitario: pgtype.Int8{Int64: costo, Valid: true},
		StockResultante: quedan, CompraID: pgtype.Int8{Int64: compra, Valid: true},
	})
}

// egresoDeCompra: el pago de contado sale como un egreso por lo pagado (total
// menos retenciones). Categoría: la de la mercancía, o la del gasto de mayor valor (D4).
func (s *Service) egresoDeCompra(ctx context.Context, q *db.Queries, p compraPreparada, compra int64, in NuevaCompra, t totales, usuario int64) error {
	var categoria int64
	deducible := false
	porCategoria := map[int64]int64{}
	mercancia := int64(0)
	for _, l := range p.lineas {
		if l.ProductoID != nil {
			mercancia += l.Total
			deducible = true
		} else {
			porCategoria[*l.CategoriaID] += l.Total
			deducible = deducible || l.Deducible
		}
	}
	mayor := mercancia
	for id, v := range porCategoria {
		if v > mayor || (v == mayor && categoria != 0 && id < categoria) {
			categoria, mayor = id, v
		}
	}
	if categoria == 0 {
		id, err := q.CategoriaPorNombre(ctx, db.CategoriaPorNombreParams{ProveedorID: p.prov, Nombre: categoriaMercancia})
		if database.NoEncontrado(err) {
			id, err = q.CrearCategoriaCompra(ctx, db.CrearCategoriaCompraParams{ProveedorID: p.prov, Nombre: categoriaMercancia})
		}
		if err != nil {
			return err
		}
		categoria = id
	}
	pagado := t.Total - t.Retenciones
	documentoTercero := p.tercero.Numero
	if p.tercero.Dv.Valid {
		documentoTercero += "-" + strconv.Itoa(int(p.tercero.Dv.Int16))
	}
	concepto := fmt.Sprintf("Compra %d", compra)
	if p.numero != "" {
		concepto += " · factura " + p.numero
	}
	egreso, err := q.CrearEgresoCompra(ctx, db.CrearEgresoCompraParams{
		ProveedorID: p.prov, SucursalID: p.sucursal, Fecha: pgtype.Date{Time: fecha.Hoy(), Valid: true}, Valor: pagado,
		Medio: in.Medio, CuentaBancariaID: opcional(in.CuentaBancariaID), CategoriaID: categoria, Deducible: deducible,
		Beneficiario: p.tercero.RazonSocial, BeneficiarioDocumento: texto(documentoTercero), Concepto: concepto,
		CompraID: pgtype.Int8{Int64: compra, Valid: true}, CreadoPor: usuario,
	})
	if err != nil {
		return err
	}
	turno, err := caja.Registrar(ctx, q, caja.Movimiento{
		ProveedorID: p.prov, SucursalID: p.sucursal, Medio: in.Medio, CuentaBancariaID: in.CuentaBancariaID,
		Valor: -pagado, Origen: caja.OrigenEgreso, Fecha: fecha.Hoy(), UsuarioID: usuario, EgresoID: &egreso,
	})
	if err != nil {
		return err
	}
	if turno.Valid {
		if err := q.FijarTurnoEgreso(ctx, db.FijarTurnoEgresoParams{ID: egreso, TurnoID: turno}); err != nil {
			return err
		}
	}
	return q.FijarEgresoCompra(ctx, db.FijarEgresoCompraParams{ID: compra, EgresoID: pgtype.Int8{Int64: egreso, Valid: true}})
}

// ---------------------------------------------------------------------------
// Anular y revertir
// ---------------------------------------------------------------------------

// AnularCompra: solo una con factura del proveedor. La de documento soporte se
// revierte al descartarlo o, si ya está validado, se corrige con una nota de ajuste.
func (s *Service) AnularCompra(ctx context.Context, actor auth.Sesion, id int64, motivo string, m auth.Meta) (Compra, error) {
	motivo, err := validacion.Texto("motivo", motivo, maxObservacion, true)
	if err != nil {
		return Compra{}, validacion.Nuevo("motivo", "Escribe por qué anulas la compra")
	}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		c, err := s.compraDeCuenta(ctx, q, actor, id)
		if err != nil {
			return err
		}
		if c.Soporte == SoporteDocumento {
			return ErrCompraConSoporte
		}
		if err := revertirCompra(ctx, q, actor.UsuarioID, id, motivo); err != nil {
			return err
		}
		s.evento(ctx, q, actor.UsuarioID, c.ProveedorID, auditoria.CompraAnulada, "compra", id, m, map[string]any{"motivo": motivo})
		return nil
	})
	if err != nil {
		return Compra{}, err
	}
	return s.Compra(ctx, actor, id)
}

func (s *Service) compraDeCuenta(ctx context.Context, q *db.Queries, actor auth.Sesion, id int64) (db.CompraParaAnularRow, error) {
	c, err := q.CompraParaAnular(ctx, id)
	if database.NoEncontrado(err) || (err == nil && (actor.ProveedorID == nil || *actor.ProveedorID != c.ProveedorID)) {
		return c, auth.ErrNoEncontrado
	}
	if err != nil {
		return c, err
	}
	if _, err := actor.SucursalesVisibles(&c.SucursalID); err != nil {
		return c, auth.ErrNoEncontrado
	}
	return c, nil
}

// revertirCompra: la mercancía sale (aunque el stock quede negativo: ya se
// vendió) y el egreso se anula, con el dinero de vuelta a donde salió.
func revertirCompra(ctx context.Context, q *db.Queries, usuario, id int64, motivo string) error {
	c, err := q.CompraParaAnular(ctx, id)
	if err != nil {
		return err
	}
	if c.AnuladaEn.Valid {
		return ErrCompraAnulada
	}
	entradas, err := q.EntradasDeCompra(ctx, pgtype.Int8{Int64: id, Valid: true})
	if err != nil {
		return err
	}
	for _, e := range entradas {
		if _, err := q.StockDeProducto(ctx, e.ProductoID); err != nil {
			return err
		}
		quedan, err := q.MoverStockDocumento(ctx, db.MoverStockDocumentoParams{ID: e.ProductoID, Cantidad: -e.Cantidad})
		if err != nil {
			return err
		}
		if err := q.CrearMovimientoStockCompra(ctx, db.CrearMovimientoStockCompraParams{
			ProductoID: e.ProductoID, Cantidad: -e.Cantidad, Motivo: db.MotivoMovimientoStockReversionCompra, UsuarioID: usuario,
			Nota: texto(fmt.Sprintf("Compra %d anulada", id)), StockResultante: quedan, CompraID: pgtype.Int8{Int64: id, Valid: true},
		}); err != nil {
			return err
		}
	}
	if c.EgresoID.Valid {
		e, err := q.EgresoDeCompra(ctx, c.EgresoID.Int64)
		if err != nil {
			return err
		}
		if !e.AnuladoEn.Valid {
			var cuenta *int64
			if e.CuentaBancariaID.Valid {
				cuenta = &e.CuentaBancariaID.Int64
			}
			if _, err := caja.Registrar(ctx, q, caja.Movimiento{
				ProveedorID: c.ProveedorID, SucursalID: c.SucursalID, Medio: e.Medio, CuentaBancariaID: cuenta, Valor: e.Valor,
				Origen: caja.OrigenAnulacionEgreso, Fecha: fecha.Hoy(), UsuarioID: usuario, EgresoID: &e.ID,
			}); err != nil {
				return err
			}
			if err := q.AnularEgresoCompra(ctx, db.AnularEgresoCompraParams{
				ID: e.ID, UsuarioID: pgtype.Int8{Int64: usuario, Valid: true}, Motivo: texto(motivo),
			}); err != nil {
				return err
			}
		}
	}
	return q.AnularCompra(ctx, db.AnularCompraParams{ID: id, UsuarioID: pgtype.Int8{Int64: usuario, Valid: true}, Motivo: texto(motivo)})
}

// ---------------------------------------------------------------------------
// Consultar
// ---------------------------------------------------------------------------

type LineaDeCompra struct {
	ID          int64   `json:"id"`
	ProductoID  *int64  `json:"producto_id"`
	CategoriaID *int64  `json:"categoria_id"`
	Categoria   *string `json:"categoria"`
	Deducible   bool    `json:"deducible"`
	Codigo      string  `json:"codigo"`
	Nombre      string  `json:"nombre"`
	Unidad      string  `json:"unidad"`
	Cantidad    int32   `json:"cantidad"`
	Precio      int64   `json:"precio"`
	IvaPct      int16   `json:"iva_pct"`
	Base        int64   `json:"base"`
	IVA         int64   `json:"iva"`
	Retenciones int64   `json:"retenciones"`
	Total       int64   `json:"total"`
}

type Compra struct {
	ID                int64           `json:"id"`
	SucursalID        int64           `json:"sucursal_id"`
	Sucursal          string          `json:"sucursal"`
	TerceroID         int64           `json:"tercero_id"`
	Tercero           string          `json:"tercero"`
	TerceroDocumento  string          `json:"tercero_documento"`
	Fecha             time.Time       `json:"fecha"`
	Soporte           string          `json:"soporte"`
	NumeroFactura     *string         `json:"numero_factura_proveedor"`
	ConAdjunto        bool            `json:"con_adjunto"`
	DocumentoID       *int64          `json:"documento_id"`
	DocumentoNumero   *string         `json:"documento_numero"`
	DocumentoEstado   *string         `json:"documento_estado"`
	DocumentoAmbiente *string         `json:"documento_ambiente"`
	FormaPago         string          `json:"forma_pago"`
	Medio             string          `json:"medio"`
	Cuenta            *string         `json:"cuenta"`
	EgresoID          *int64          `json:"egreso_id"`
	Retenciones       []Retencion     `json:"retenciones"`
	Lineas            []LineaDeCompra `json:"lineas"`
	Subtotal          int64           `json:"subtotal"`
	IVA               int64           `json:"iva"`
	TotalRetenciones  int64           `json:"total_retenciones"`
	Total             int64           `json:"total"`
	Pagado            int64           `json:"pagado"`
	Observacion       *string         `json:"observacion"`
	Anulada           bool            `json:"anulada"`
	MotivoAnulacion   *string         `json:"motivo_anulacion"`
	CreadoEn          time.Time       `json:"creado_en"`
	CreadoPor         string          `json:"creado_por"`
	adjunto           string
}

func (s *Service) Compra(ctx context.Context, actor auth.Sesion, id int64) (Compra, error) {
	c, err := s.q.ObtenerCompra(ctx, id)
	if database.NoEncontrado(err) || (err == nil && (actor.ProveedorID == nil || *actor.ProveedorID != c.ProveedorID)) {
		return Compra{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return Compra{}, err
	}
	if _, err := actor.SucursalesVisibles(&c.SucursalID); err != nil {
		return Compra{}, auth.ErrNoEncontrado
	}
	doc := c.TerceroNumero
	if c.TerceroDv.Valid {
		doc += "-" + strconv.Itoa(int(c.TerceroDv.Int16))
	}
	res := Compra{
		ID: c.ID, SucursalID: c.SucursalID, Sucursal: c.Sucursal, TerceroID: c.TerceroID, Tercero: c.Tercero,
		TerceroDocumento: doc, Fecha: c.Fecha.Time, Soporte: c.Soporte, NumeroFactura: ptrTexto(c.NumeroFacturaProveedor),
		ConAdjunto: c.Adjunto.Valid, DocumentoID: ptrInt8(c.DocumentoID), DocumentoNumero: ptrTexto(c.DocumentoNumero),
		DocumentoEstado: ptrTexto(c.DocumentoEstado), DocumentoAmbiente: ptrTexto(c.DocumentoAmbiente), FormaPago: c.FormaPago,
		Medio: c.Medio, EgresoID: ptrInt8(c.EgresoID), Subtotal: c.Subtotal, IVA: c.Iva, TotalRetenciones: c.TotalRetenciones,
		Total: c.Total, Pagado: c.Total - c.TotalRetenciones, Observacion: ptrTexto(c.Observacion), Anulada: c.AnuladaEn.Valid,
		MotivoAnulacion: ptrTexto(c.MotivoAnulacion), CreadoEn: c.CreadoEn.Time, CreadoPor: c.CreadoPor,
		Retenciones: []Retencion{}, Lineas: []LineaDeCompra{}, adjunto: c.Adjunto.String,
	}
	if c.CuentaBanco.Valid {
		cuenta := c.CuentaBanco.String + " " + enmascarar(c.CuentaNumero.String)
		res.Cuenta = &cuenta
	}
	_ = json.Unmarshal(c.Retenciones, &res.Retenciones)
	lineas, err := s.q.LineasCompra(ctx, id)
	if err != nil {
		return Compra{}, err
	}
	for _, l := range lineas {
		res.Lineas = append(res.Lineas, LineaDeCompra{
			ID: l.ID, ProductoID: ptrInt8(l.ProductoID), CategoriaID: ptrInt8(l.CategoriaID), Categoria: ptrTexto(l.Categoria),
			Deducible: l.Deducible, Codigo: l.Codigo, Nombre: l.Nombre, Unidad: l.UnidadDian, Cantidad: l.Cantidad,
			Precio: l.Precio, IvaPct: l.IvaPct, Base: l.Base, IVA: l.Iva, Retenciones: l.Retenciones, Total: l.Total,
		})
	}
	return res, nil
}

// Adjunto: el archivo de la factura del proveedor de una compra visible.
func (s *Service) Adjunto(ctx context.Context, actor auth.Sesion, id int64) (string, error) {
	c, err := s.Compra(ctx, actor, id)
	if err != nil {
		return "", err
	}
	if c.adjunto == "" {
		return "", auth.ErrNoEncontrado
	}
	return c.adjunto, nil
}

type FiltroCompras struct {
	SucursalID *int64
	TerceroID  *int64
	Soporte    string
	Desde      string
	Hasta      string
	Q          string
	Pagina     int32
}

type FilaCompra struct {
	ID                int64     `json:"id"`
	SucursalID        int64     `json:"sucursal_id"`
	Sucursal          string    `json:"sucursal"`
	Fecha             time.Time `json:"fecha"`
	Tercero           string    `json:"tercero"`
	Soporte           string    `json:"soporte"`
	NumeroFactura     *string   `json:"numero_factura_proveedor"`
	DocumentoNumero   *string   `json:"documento_numero"`
	DocumentoEstado   *string   `json:"documento_estado"`
	DocumentoAmbiente *string   `json:"documento_ambiente"`
	Medio             string    `json:"medio"`
	Total             int64     `json:"total"`
	TotalRetenciones  int64     `json:"total_retenciones"`
	Anulada           bool      `json:"anulada"`
}

type Compras struct {
	Filas  []FilaCompra `json:"filas"`
	Total  int32        `json:"total"`
	Pagina int32        `json:"pagina"`
}

func fechaFiltro(campo, v string) (pgtype.Date, error) {
	if v == "" {
		return pgtype.Date{}, nil
	}
	f, err := time.Parse(time.DateOnly, v)
	if err != nil {
		return pgtype.Date{}, validacion.Nuevo(campo, "Fecha inválida")
	}
	return pgtype.Date{Time: f, Valid: true}, nil
}

func (s *Service) Compras(ctx context.Context, actor auth.Sesion, f FiltroCompras) (Compras, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return Compras{}, err
	}
	ids, err := actor.SucursalesVisibles(f.SucursalID)
	if err != nil {
		return Compras{}, err
	}
	desde, err := fechaFiltro("desde", f.Desde)
	if err != nil {
		return Compras{}, err
	}
	hasta, err := fechaFiltro("hasta", f.Hasta)
	if err != nil {
		return Compras{}, err
	}
	pagina := max(f.Pagina, 1)
	filas, err := s.q.ListarCompras(ctx, db.ListarComprasParams{
		ProveedorID: prov, SucursalIds: ids, Soporte: texto(f.Soporte), TerceroID: opcional(f.TerceroID), Desde: desde, Hasta: hasta,
		Q: texto(validacion.EscaparLike(strings.TrimSpace(f.Q))), Limite: porPagina, Desplazamiento: (pagina - 1) * porPagina,
	})
	if err != nil {
		return Compras{}, err
	}
	res := Compras{Filas: make([]FilaCompra, 0, len(filas)), Pagina: pagina}
	for _, r := range filas {
		res.Total = r.TotalFilas
		res.Filas = append(res.Filas, FilaCompra{
			ID: r.ID, SucursalID: r.SucursalID, Sucursal: r.Sucursal, Fecha: r.Fecha.Time, Tercero: r.Tercero, Soporte: r.Soporte,
			NumeroFactura: ptrTexto(r.NumeroFacturaProveedor), DocumentoNumero: ptrTexto(r.DocumentoNumero),
			DocumentoEstado: ptrTexto(r.DocumentoEstado), DocumentoAmbiente: ptrTexto(r.DocumentoAmbiente), Medio: r.Medio,
			Total: r.Total, TotalRetenciones: r.TotalRetenciones, Anulada: r.AnuladaEn.Valid,
		})
	}
	return res, nil
}

// enmascarar: "**** 1234".
func enmascarar(numero string) string {
	if len(numero) <= 4 {
		return numero
	}
	return "**** " + numero[len(numero)-4:]
}
