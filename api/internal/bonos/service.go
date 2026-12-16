// Package bonos: reglas de bono y billetera de las ferreterías, ambas por
// sucursal (docs/bonos.md).
//
// Una regla dice qué compra gana bono: un producto, una categoría o todo el
// catálogo de la distribuidora, desde cierta cantidad de un mismo producto,
// con un porcentaje del valor sin IVA. Solo la distribuidora (rol proveedor)
// crea y edita sus reglas; el superadmin y el operador solo las ven.
package bonos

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
	"github.com/sebasBetancourt/marketplace/api/internal/sucursales"
)

const (
	maxNombre       = 120
	maxCantidad     = 100_000
	maxPorcentajeBP = 10_000 // 100 %
	maxVenceDias    = 3650
	formatoFecha    = "2006-01-02"
)

var ErrSoloDistribuidora = errors.New("solo la distribuidora crea y edita sus reglas de bono")

type Service struct {
	pool  *pgxpool.Pool
	q     *db.Queries
	audit *auditoria.Registrador
}

func NuevoService(pool *pgxpool.Pool, audit *auditoria.Registrador) *Service {
	return &Service{pool: pool, q: db.New(pool), audit: audit}
}

type Regla struct {
	ID              int64
	ProveedorID     int64
	ProveedorNombre string
	SucursalID      int64
	SucursalNombre  string
	Nombre          string
	Alcance         db.AlcanceBono
	ProductoID      *int64
	ProductoNombre  *string
	ProductoSKU     *string
	ProductoPrecio  *int64 // sin IVA; para la vista previa del panel
	CategoriaID     *int64
	CategoriaNombre *string
	CantidadMinima  int32
	PorcentajeBP    int32
	VigenteDesde    string  // AAAA-MM-DD
	VigenteHasta    *string // AAAA-MM-DD; nil = sin fecha de fin
	VenceDias       *int32  // nil = el bono no vence
	Activa          bool
	Vigente         bool // activa y dentro de las fechas hoy
	CreadoEn        time.Time
	ActualizadoEn   time.Time
}

// alcance: la distribuidora de la sesión, o todas (superadmin y operador sin distribuidora).
func alcance(actor auth.Sesion) pgtype.Int8 {
	if actor.ProveedorID != nil {
		return pgtype.Int8{Int64: *actor.ProveedorID, Valid: true}
	}
	return pgtype.Int8{}
}

// Listar devuelve las reglas de las sucursales que la sesión puede ver (o solo
// de sucursalID, la elegida en el selector del panel).
func (s *Service) Listar(ctx context.Context, actor auth.Sesion, sucursalID *int64, activa *bool) ([]Regla, error) {
	if actor.Rol == db.RolUsuarioProveedor && actor.ProveedorID == nil {
		return nil, auth.ErrNoEncontrado
	}
	sucursales, err := actor.SucursalesVisibles(sucursalID)
	if err != nil {
		return []Regla{}, nil
	}
	filtro := pgtype.Bool{}
	if activa != nil {
		filtro = pgtype.Bool{Bool: *activa, Valid: true}
	}
	filas, err := s.q.ListarReglasBono(ctx, db.ListarReglasBonoParams{
		ProveedorID: alcance(actor), SucursalIds: sucursales, Activa: filtro,
	})
	if err != nil {
		return nil, err
	}
	res := make([]Regla, len(filas))
	for i, f := range filas {
		res[i] = regla(db.ObtenerReglaBonoRow(f))
	}
	return res, nil
}

func (s *Service) Obtener(ctx context.Context, actor auth.Sesion, id int64) (Regla, error) {
	f, err := s.q.ObtenerReglaBono(ctx, db.ObtenerReglaBonoParams{ID: id, ProveedorID: alcance(actor)})
	if database.NoEncontrado(err) {
		return Regla{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return Regla{}, err
	}
	if _, err := actor.SucursalesVisibles(&f.SucursalID); err != nil {
		return Regla{}, auth.ErrNoEncontrado
	}
	return regla(f), nil
}

type Datos struct {
	// Sucursal de la regla, solo al crear (sin ella, la principal). No se cambia después.
	SucursalID     *int64
	Nombre         string
	Alcance        db.AlcanceBono
	ProductoID     *int64
	CategoriaID    *int64
	CantidadMinima int32
	PorcentajeBP   int32
	VigenteDesde   string
	VigenteHasta   *string
	VenceDias      *int32
	Activa         bool
}

type limpios struct {
	nombre       string
	producto     pgtype.Int8
	categoria    pgtype.Int8
	desde, hasta pgtype.Date
	vence        pgtype.Int4
}

// validar revisa la regla y que el producto o la categoría existan y le correspondan.
func (s *Service) validar(ctx context.Context, sucursalID int64, d Datos) (limpios, error) {
	var l limpios
	var err error
	if l.nombre, err = validacion.Texto("nombre", d.Nombre, maxNombre, true); err != nil {
		return l, err
	}
	switch d.Alcance {
	case db.AlcanceBonoProducto:
		if d.ProductoID == nil {
			return l, validacion.Nuevo("producto_id", "Elige el producto")
		}
		es, err := s.q.ProductoEsDeSucursal(ctx, db.ProductoEsDeSucursalParams{ID: *d.ProductoID, SucursalID: sucursalID})
		if err != nil {
			return l, err
		}
		if !es {
			return l, validacion.Nuevo("producto_id", "El producto no existe o no es de tu distribuidora")
		}
		l.producto = pgtype.Int8{Int64: *d.ProductoID, Valid: true}
	case db.AlcanceBonoCategoria:
		if d.CategoriaID == nil {
			return l, validacion.Nuevo("categoria_id", "Elige la categoría")
		}
		c, err := s.q.ObtenerCategoria(ctx, *d.CategoriaID)
		if database.NoEncontrado(err) || (err == nil && !c.Activa) {
			return l, validacion.Nuevo("categoria_id", "La categoría no existe o está inactiva")
		}
		if err != nil {
			return l, err
		}
		l.categoria = pgtype.Int8{Int64: *d.CategoriaID, Valid: true}
	case db.AlcanceBonoCatalogo:
	default:
		return l, validacion.Nuevo("alcance", "Elige a qué aplica el bono")
	}
	if d.CantidadMinima < 1 || d.CantidadMinima > maxCantidad {
		return l, validacion.Nuevof("cantidad_minima", "La cantidad mínima debe estar entre 1 y %d", maxCantidad)
	}
	if d.PorcentajeBP < 1 || d.PorcentajeBP > maxPorcentajeBP {
		return l, validacion.Nuevo("porcentaje_bp", "El porcentaje debe ser mayor que 0 y máximo 100 %")
	}
	desde, err := time.Parse(formatoFecha, d.VigenteDesde)
	if err != nil {
		return l, validacion.Nuevo("vigente_desde", "Fecha de inicio inválida")
	}
	l.desde = pgtype.Date{Time: desde, Valid: true}
	if d.VigenteHasta != nil && *d.VigenteHasta != "" {
		hasta, err := time.Parse(formatoFecha, *d.VigenteHasta)
		if err != nil {
			return l, validacion.Nuevo("vigente_hasta", "Fecha de fin inválida")
		}
		if hasta.Before(desde) {
			return l, validacion.Nuevo("vigente_hasta", "La fecha de fin no puede ser antes del inicio")
		}
		l.hasta = pgtype.Date{Time: hasta, Valid: true}
	}
	if d.VenceDias != nil {
		if *d.VenceDias < 1 || *d.VenceDias > maxVenceDias {
			return l, validacion.Nuevof("vence_dias", "El bono debe vencer entre 1 y %d días después de ganado", maxVenceDias)
		}
		l.vence = pgtype.Int4{Int32: *d.VenceDias, Valid: true}
	}
	return l, nil
}

// Crear agrega una regla a una sucursal. La crea un usuario de la cuenta (dueño
// o equipo con bonos:administrar) en una de sus sucursales.
func (s *Service) Crear(ctx context.Context, actor auth.Sesion, d Datos, m auth.Meta) (Regla, error) {
	if actor.ProveedorID == nil {
		return Regla{}, ErrSoloDistribuidora
	}
	prov := *actor.ProveedorID
	sucursal, err := sucursales.Resolver(ctx, s.q, actor, d.SucursalID)
	if err != nil {
		return Regla{}, err
	}
	l, err := s.validar(ctx, sucursal, d)
	if err != nil {
		return Regla{}, err
	}
	var id int64
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		id, err = q.CrearReglaBono(ctx, db.CrearReglaBonoParams{
			ProveedorID: prov, SucursalID: sucursal, Nombre: l.nombre, Alcance: d.Alcance, ProductoID: l.producto, CategoriaID: l.categoria,
			CantidadMinima: d.CantidadMinima, PorcentajeBp: d.PorcentajeBP, VigenteDesde: l.desde,
			VigenteHasta: l.hasta, VenceDias: l.vence, Activa: d.Activa, CreadoPor: actor.UsuarioID,
		})
		if err != nil {
			return err
		}
		s.audit.RegistrarCon(ctx, q, evento(actor, prov, id, auditoria.ReglaBonoCreada, m, d))
		return nil
	})
	if err != nil {
		return Regla{}, err
	}
	return s.Obtener(ctx, actor, id)
}

// Editar cambia la regla para los pedidos que se envíen desde ahora. Los
// pedidos ya enviados conservan la regla con la que se hicieron.
func (s *Service) Editar(ctx context.Context, actor auth.Sesion, id int64, d Datos, m auth.Meta) (Regla, error) {
	if actor.ProveedorID == nil {
		return Regla{}, ErrSoloDistribuidora
	}
	prov := *actor.ProveedorID
	// La regla tiene que ser de una sucursal que el usuario ve; la sucursal no cambia.
	antes, err := s.Obtener(ctx, actor, id)
	if err != nil {
		return Regla{}, err
	}
	l, err := s.validar(ctx, antes.SucursalID, d)
	if err != nil {
		return Regla{}, err
	}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		n, err := q.ActualizarReglaBono(ctx, db.ActualizarReglaBonoParams{
			ID: id, ProveedorID: prov, Nombre: l.nombre, Alcance: d.Alcance, ProductoID: l.producto,
			CategoriaID: l.categoria, CantidadMinima: d.CantidadMinima, PorcentajeBp: d.PorcentajeBP,
			VigenteDesde: l.desde, VigenteHasta: l.hasta, VenceDias: l.vence, Activa: d.Activa,
		})
		if err != nil {
			return err
		}
		if n == 0 {
			return auth.ErrNoEncontrado // no existe o es de otra distribuidora
		}
		s.audit.RegistrarCon(ctx, q, evento(actor, prov, id, auditoria.ReglaBonoEditada, m, d))
		return nil
	})
	if err != nil {
		return Regla{}, err
	}
	return s.Obtener(ctx, actor, id)
}

func evento(actor auth.Sesion, proveedorID, id int64, accion string, m auth.Meta, d Datos) auditoria.Evento {
	return auditoria.Evento{
		UsuarioID: &actor.UsuarioID, ProveedorID: &proveedorID, Accion: accion,
		Entidad: "regla_bono", EntidadID: &id, IP: m.IP, UserAgent: m.UserAgent,
		Datos: map[string]any{
			"alcance": d.Alcance, "cantidad_minima": d.CantidadMinima, "porcentaje_bp": d.PorcentajeBP,
			"activa": d.Activa, "vence_dias": d.VenceDias,
		},
	}
}

func regla(f db.ObtenerReglaBonoRow) Regla {
	r := Regla{
		ID: f.ID, ProveedorID: f.ProveedorID, ProveedorNombre: f.ProveedorNombre,
		SucursalID: f.SucursalID, SucursalNombre: f.SucursalNombre, Nombre: f.Nombre, Alcance: f.Alcance,
		ProductoID: ptrInt8(f.ProductoID), ProductoNombre: ptrTexto(f.ProductoNombre), ProductoSKU: ptrTexto(f.ProductoSku),
		ProductoPrecio: ptrInt8(f.ProductoPrecio), CategoriaID: ptrInt8(f.CategoriaID), CategoriaNombre: ptrTexto(f.CategoriaNombre),
		CantidadMinima: f.CantidadMinima, PorcentajeBP: f.PorcentajeBp, VigenteDesde: f.VigenteDesde.Time.Format(formatoFecha),
		Activa: f.Activa, Vigente: f.Vigente, CreadoEn: f.CreadoEn.Time, ActualizadoEn: f.ActualizadoEn.Time,
	}
	if f.VigenteHasta.Valid {
		h := f.VigenteHasta.Time.Format(formatoFecha)
		r.VigenteHasta = &h
	}
	if f.VenceDias.Valid {
		v := f.VenceDias.Int32
		r.VenceDias = &v
	}
	return r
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
