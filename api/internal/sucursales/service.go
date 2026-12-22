// Package sucursales: las sucursales de una cuenta (docs/contabilidad.md).
//
// Una sucursal es el vendedor que ve la ferretería en la tienda y la unidad
// que divide catálogo, stock, pedidos, clientes y bonos. Toda cuenta tiene una
// principal, que no se desactiva. Solo el dueño crea, edita y desactiva; el
// equipo ve las sucursales que tiene asignadas.
package sucursales

import (
	"context"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/slug"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

const (
	maxNombre    = 120
	maxSlug      = 80
	maxCiudad    = 100
	maxDireccion = 300
	maxEmail     = 254
)

type Service struct {
	pool  *pgxpool.Pool
	q     *db.Queries
	auth  *auth.Service
	audit *auditoria.Registrador
}

func NuevoService(pool *pgxpool.Pool, authSvc *auth.Service, audit *auditoria.Registrador) *Service {
	return &Service{pool: pool, q: db.New(pool), auth: authSvc, audit: audit}
}

type Sucursal struct {
	ID                 int64                 `json:"id"`
	ProveedorID        int64                 `json:"proveedor_id"`
	Nombre             string                `json:"nombre"`
	Slug               string                `json:"slug"`
	Ciudad             string                `json:"ciudad"`
	Direccion          *string               `json:"direccion"`
	WhatsApp           *string               `json:"whatsapp"`
	Email              *string               `json:"email"`
	VisibilidadPrecios db.VisibilidadPrecios `json:"visibilidad_precios"`
	EsPrincipal        bool                  `json:"es_principal"`
	Activa             bool                  `json:"activa"`
	ProductosActivos   int64                 `json:"productos_activos"`
	Pedidos            int64                 `json:"pedidos"`
	// El slug (la URL en la tienda) solo se cambia si la sucursal aún no tiene pedidos.
	SlugEditable bool `json:"slug_editable"`
	// Plazo que se propone al pasar un cliente a crédito (docs/plan-fase2-clientes.md).
	PlazoCreditoDefecto int32 `json:"plazo_credito_defecto"`
	// Recibos de caja: RC-0001 (docs/plan-fase3-cartera.md, D8).
	PrefijoRecibo string `json:"prefijo_recibo"`
	// Guías de despacho: GD-0001 (docs/plan-fase4-despacho.md, D7).
	PrefijoGuia string `json:"prefijo_guia"`
	// Ventas de mostrador: VM-0001 (docs/plan-fase5-mostrador-caja.md, D2).
	PrefijoVenta string `json:"prefijo_venta"`
	// Hasta esta fecha la cartera vive en Siscontri.
	FechaCorteCartera *time.Time `json:"fecha_corte_cartera"`
	CreadoEn          time.Time  `json:"creado_en"`
	ActualizadoEn     time.Time  `json:"actualizado_en"`
}

type Datos struct {
	Nombre             string                `json:"nombre"`
	Slug               string                `json:"slug"` // opcional: si va vacío, sale del nombre
	Ciudad             string                `json:"ciudad"`
	Direccion          string                `json:"direccion"`
	WhatsApp           string                `json:"whatsapp"`
	Email              string                `json:"email"`
	VisibilidadPrecios db.VisibilidadPrecios `json:"visibilidad_precios"`
	// Opcional: sin él, 30 días al crear y el que tenía al editar.
	PlazoCreditoDefecto *int32 `json:"plazo_credito_defecto"`
	// Opcionales al editar (sin ellos, se conserva lo que tenía). Prefijo: 1 a 6
	// mayúsculas o dígitos. Fecha de corte: AAAA-MM-DD; vacía la quita.
	PrefijoRecibo     *string `json:"prefijo_recibo"`
	PrefijoGuia       *string `json:"prefijo_guia"`
	PrefijoVenta      *string `json:"prefijo_venta"`
	FechaCorteCartera *string `json:"fecha_corte_cartera"`
}

// plazoDefecto: el plazo de crédito por defecto de una sucursal nueva.
const plazoDefecto = 30

func opcional(v *int64) pgtype.Int8 {
	if v == nil {
		return pgtype.Int8{}
	}
	return pgtype.Int8{Int64: *v, Valid: true}
}

func texto(s string) pgtype.Text { return pgtype.Text{String: s, Valid: s != ""} }

func ptrTexto(v pgtype.Text) *string {
	if !v.Valid {
		return nil
	}
	return &v.String
}

var prefijoValido = regexp.MustCompile(`^[A-Z0-9]{1,6}$`)

func ptrFecha(d pgtype.Date) *time.Time {
	if !d.Valid {
		return nil
	}
	return &d.Time
}

func desde(f db.ObtenerSucursalRow) Sucursal {
	return Sucursal{
		ID: f.ID, ProveedorID: f.ProveedorID, Nombre: f.Nombre, Slug: f.Slug, Ciudad: f.Ciudad,
		Direccion: ptrTexto(f.Direccion), WhatsApp: ptrTexto(f.Whatsapp), Email: ptrTexto(f.Email),
		VisibilidadPrecios: f.VisibilidadPrecios, EsPrincipal: f.EsPrincipal, Activa: f.Activa,
		ProductosActivos: f.ProductosActivos, Pedidos: f.Pedidos,
		// La principal conserva el slug de la cuenta mientras la tienda lo lea de ahí (paso 4).
		SlugEditable:        f.Pedidos == 0 && !f.EsPrincipal,
		PlazoCreditoDefecto: f.PlazoCreditoDefecto,
		PrefijoRecibo:       f.PrefijoRecibo,
		PrefijoGuia:         f.PrefijoGuia,
		PrefijoVenta:        f.PrefijoVenta,
		FechaCorteCartera:   ptrFecha(f.FechaCorteCartera),
		CreadoEn:            f.CreadoEn.Time, ActualizadoEn: f.ActualizadoEn.Time,
	}
}

// Listar devuelve las sucursales que la sesión puede ver. El superadmin pasa
// proveedorID para ver las de una cuenta.
func (s *Service) Listar(ctx context.Context, actor auth.Sesion, proveedorID *int64) ([]Sucursal, error) {
	prov := actor.ProveedorID
	if actor.Rol == db.RolUsuarioSuperadmin {
		prov = proveedorID
	}
	if prov == nil {
		return nil, auth.ErrNoEncontrado
	}
	visibles, err := actor.SucursalesVisibles(nil)
	if err != nil {
		return nil, err
	}
	filas, err := s.q.ListarSucursales(ctx, db.ListarSucursalesParams{ProveedorID: opcional(prov), SucursalIds: visibles})
	if err != nil {
		return nil, err
	}
	res := make([]Sucursal, len(filas))
	for i, f := range filas {
		res[i] = desde(db.ObtenerSucursalRow(f))
	}
	return res, nil
}

func (s *Service) Obtener(ctx context.Context, actor auth.Sesion, id int64) (Sucursal, error) {
	if _, err := actor.SucursalesVisibles(&id); err != nil {
		return Sucursal{}, err
	}
	prov := actor.ProveedorID
	if actor.Rol != db.RolUsuarioSuperadmin && prov == nil {
		return Sucursal{}, auth.ErrNoEncontrado
	}
	f, err := s.q.ObtenerSucursal(ctx, db.ObtenerSucursalParams{ID: id, ProveedorID: opcional(prov)})
	if database.NoEncontrado(err) {
		return Sucursal{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return Sucursal{}, err
	}
	return desde(f), nil
}

// cuenta: crear y editar es solo del dueño, siempre en su propia cuenta.
func cuenta(actor auth.Sesion) (int64, error) {
	if actor.Rol != db.RolUsuarioProveedor || actor.ProveedorID == nil {
		return 0, auth.ErrNoEncontrado
	}
	return *actor.ProveedorID, nil
}

func (s *Service) validar(in *Datos) error {
	var err error
	campos := []struct {
		nombre      string
		valor       *string
		maximo      int
		obligatorio bool
	}{
		{"nombre", &in.Nombre, maxNombre, true},
		{"slug", &in.Slug, maxSlug, false},
		{"ciudad", &in.Ciudad, maxCiudad, true},
		{"direccion", &in.Direccion, maxDireccion, false},
		{"whatsapp", &in.WhatsApp, 30, false},
		{"email", &in.Email, maxEmail, false},
	}
	for _, c := range campos {
		if *c.valor, err = validacion.Texto(c.nombre, *c.valor, c.maximo, c.obligatorio); err != nil {
			return err
		}
	}
	if in.WhatsApp != "" {
		if in.WhatsApp, err = s.auth.NormalizarTelefono(in.WhatsApp); err != nil {
			return validacion.Nuevo("whatsapp", "Número de WhatsApp inválido")
		}
	}
	in.Email = strings.ToLower(in.Email)
	if in.Email != "" && !strings.Contains(in.Email, "@") {
		return validacion.Nuevo("email", "Email inválido")
	}
	if in.PlazoCreditoDefecto != nil && (*in.PlazoCreditoDefecto < 1 || *in.PlazoCreditoDefecto > 365) {
		return validacion.Nuevo("plazo_credito_defecto", "El plazo debe estar entre 1 y 365 días")
	}
	for _, c := range []struct {
		campo, ejemplo string
		valor          **string
	}{{"prefijo_recibo", "RC", &in.PrefijoRecibo}, {"prefijo_guia", "GD", &in.PrefijoGuia}, {"prefijo_venta", "VM", &in.PrefijoVenta}} {
		if *c.valor == nil {
			continue
		}
		p := strings.ToUpper(strings.TrimSpace(**c.valor))
		if !prefijoValido.MatchString(p) {
			return validacion.Nuevof(c.campo, "Usa de 1 a 6 letras o números, sin espacios (ej.: %s)", c.ejemplo)
		}
		*c.valor = &p
	}
	if in.FechaCorteCartera != nil && *in.FechaCorteCartera != "" {
		if _, err := time.Parse(time.DateOnly, *in.FechaCorteCartera); err != nil {
			return validacion.Nuevo("fecha_corte_cartera", "Fecha inválida")
		}
	}
	if !in.VisibilidadPrecios.Valid() {
		return validacion.Nuevo("visibilidad_precios", "Elige quién ve los precios de esta sucursal")
	}
	if in.Slug != "" {
		limpio := slug.Desde(in.Slug)
		if limpio != in.Slug {
			return validacion.Nuevo("slug", "Usa solo minúsculas, números y guiones (ej.: ferreteria-centro)")
		}
	}
	return nil
}

// slugLibre: el slug de una sucursal es la URL de su página en la tienda, único
// entre todas las cuentas.
func (s *Service) slugLibre(ctx context.Context, base string) (string, error) {
	base = slug.Desde(base)
	if base == "" {
		base = "sucursal"
	}
	for i := 1; i <= 50; i++ {
		candidato := base
		if i > 1 {
			candidato = fmt.Sprintf("%s-%d", base, i)
		}
		existe, err := s.q.ExisteSlugProveedor(ctx, candidato)
		if err != nil {
			return "", err
		}
		if !existe {
			return candidato, nil
		}
	}
	return "", validacion.Nuevo("nombre", "Ya hay muchas sucursales con ese nombre. Agrégale la ciudad o el barrio")
}

func (s *Service) Crear(ctx context.Context, actor auth.Sesion, in Datos, m auth.Meta) (Sucursal, error) {
	prov, err := cuenta(actor)
	if err != nil {
		return Sucursal{}, err
	}
	if err := s.validar(&in); err != nil {
		return Sucursal{}, err
	}
	base := in.Slug
	if base == "" {
		base = in.Nombre
	}
	sl, err := s.slugLibre(ctx, base)
	if err != nil {
		return Sucursal{}, err
	}
	if in.Slug != "" && sl != in.Slug {
		return Sucursal{}, validacion.Nuevo("slug", "Esa dirección ya la usa otra sucursal")
	}
	plazo := int32(plazoDefecto)
	if in.PlazoCreditoDefecto != nil {
		plazo = *in.PlazoCreditoDefecto
	}
	var id int64
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		id, err = q.CrearSucursal(ctx, db.CrearSucursalParams{
			ProveedorID: prov, Nombre: in.Nombre, Slug: sl, Ciudad: in.Ciudad, Direccion: texto(in.Direccion),
			Whatsapp: texto(in.WhatsApp), Email: texto(in.Email), VisibilidadPrecios: in.VisibilidadPrecios,
			PlazoCreditoDefecto: plazo,
		})
		if err != nil {
			return auth.ErrorDeGuardado(err)
		}
		s.audit.RegistrarCon(ctx, q, evento(actor, prov, id, auditoria.SucursalCreada, m, map[string]any{"nombre": in.Nombre, "slug": sl}))
		return nil
	})
	if err != nil {
		return Sucursal{}, err
	}
	return s.Obtener(ctx, actor, id)
}

func (s *Service) Editar(ctx context.Context, actor auth.Sesion, id int64, in Datos, m auth.Meta) (Sucursal, error) {
	prov, err := cuenta(actor)
	if err != nil {
		return Sucursal{}, err
	}
	antes, err := s.Obtener(ctx, actor, id)
	if err != nil {
		return Sucursal{}, err
	}
	if err := s.validar(&in); err != nil {
		return Sucursal{}, err
	}
	sl := antes.Slug
	if in.Slug != "" && in.Slug != antes.Slug {
		if !antes.SlugEditable {
			return Sucursal{}, validacion.Nuevo("slug", "La dirección no se puede cambiar: la sucursal ya tiene pedidos o es la principal")
		}
		if libre, err := s.slugLibre(ctx, in.Slug); err != nil {
			return Sucursal{}, err
		} else if libre != in.Slug {
			return Sucursal{}, validacion.Nuevo("slug", "Esa dirección ya la usa otra sucursal")
		}
		sl = in.Slug
	}
	plazo := antes.PlazoCreditoDefecto
	if in.PlazoCreditoDefecto != nil {
		plazo = *in.PlazoCreditoDefecto
	}
	prefijo := antes.PrefijoRecibo
	if in.PrefijoRecibo != nil {
		prefijo = *in.PrefijoRecibo
	}
	prefijoGuia := antes.PrefijoGuia
	if in.PrefijoGuia != nil {
		prefijoGuia = *in.PrefijoGuia
	}
	prefijoVenta := antes.PrefijoVenta
	if in.PrefijoVenta != nil {
		prefijoVenta = *in.PrefijoVenta
	}
	corte := pgtype.Date{}
	if antes.FechaCorteCartera != nil {
		corte = pgtype.Date{Time: *antes.FechaCorteCartera, Valid: true}
	}
	if in.FechaCorteCartera != nil {
		corte = pgtype.Date{}
		if f, err := time.Parse(time.DateOnly, *in.FechaCorteCartera); err == nil {
			corte = pgtype.Date{Time: f, Valid: true}
		}
	}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		n, err := q.ActualizarSucursal(ctx, db.ActualizarSucursalParams{
			ID: id, ProveedorID: prov, Nombre: in.Nombre, Slug: sl, Ciudad: in.Ciudad, Direccion: texto(in.Direccion),
			Whatsapp: texto(in.WhatsApp), Email: texto(in.Email), VisibilidadPrecios: in.VisibilidadPrecios,
			PlazoCreditoDefecto: plazo, PrefijoRecibo: prefijo, PrefijoGuia: prefijoGuia, PrefijoVenta: prefijoVenta, FechaCorteCartera: corte,
		})
		if err != nil {
			return auth.ErrorDeGuardado(err)
		}
		if n == 0 {
			return auth.ErrNoEncontrado
		}
		if antes.EsPrincipal {
			if err := q.SincronizarProveedorDesdePrincipal(ctx, prov); err != nil {
				return err
			}
		}
		cambios := map[string]any{}
		if antes.Nombre != in.Nombre {
			cambios["nombre"] = map[string]any{"antes": antes.Nombre, "ahora": in.Nombre}
		}
		if antes.VisibilidadPrecios != in.VisibilidadPrecios {
			cambios["visibilidad_precios"] = map[string]any{"antes": antes.VisibilidadPrecios, "ahora": in.VisibilidadPrecios}
		}
		if antes.PrefijoRecibo != prefijo {
			cambios["prefijo_recibo"] = map[string]any{"antes": antes.PrefijoRecibo, "ahora": prefijo}
		}
		if antes.PrefijoGuia != prefijoGuia {
			cambios["prefijo_guia"] = map[string]any{"antes": antes.PrefijoGuia, "ahora": prefijoGuia}
		}
		if antes.PrefijoVenta != prefijoVenta {
			cambios["prefijo_venta"] = map[string]any{"antes": antes.PrefijoVenta, "ahora": prefijoVenta}
		}
		if antes.PlazoCreditoDefecto != plazo {
			cambios["plazo_credito_defecto"] = map[string]any{"antes": antes.PlazoCreditoDefecto, "ahora": plazo}
		}
		if antes.Slug != sl {
			cambios["slug"] = map[string]any{"antes": antes.Slug, "ahora": sl}
		}
		s.audit.RegistrarCon(ctx, q, evento(actor, prov, id, auditoria.SucursalEditada, m, cambios))
		return nil
	})
	if err != nil {
		return Sucursal{}, err
	}
	return s.Obtener(ctx, actor, id)
}

// CambiarActiva activa o desactiva una sucursal. Desactivada, sus productos
// dejan de verse en la tienda; sus pedidos abiertos siguen su curso.
func (s *Service) CambiarActiva(ctx context.Context, actor auth.Sesion, id int64, activa bool, m auth.Meta) (Sucursal, error) {
	prov, err := cuenta(actor)
	if err != nil {
		return Sucursal{}, err
	}
	antes, err := s.Obtener(ctx, actor, id)
	if err != nil {
		return Sucursal{}, err
	}
	if antes.EsPrincipal && !activa {
		return Sucursal{}, validacion.Nuevo("activa", "La sucursal principal no se puede desactivar")
	}
	accion := auditoria.SucursalActivada
	if !activa {
		accion = auditoria.SucursalDesactivada
	}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		n, err := q.CambiarActivaSucursal(ctx, db.CambiarActivaSucursalParams{ID: id, ProveedorID: prov, Activa: activa})
		if err != nil {
			return err
		}
		if n == 0 {
			return auth.ErrNoEncontrado
		}
		s.audit.RegistrarCon(ctx, q, evento(actor, prov, id, accion, m, nil))
		return nil
	})
	if err != nil {
		return Sucursal{}, err
	}
	return s.Obtener(ctx, actor, id)
}

func evento(actor auth.Sesion, prov, id int64, accion string, m auth.Meta, datos map[string]any) auditoria.Evento {
	return auditoria.Evento{
		UsuarioID: &actor.UsuarioID, ProveedorID: &prov, Accion: accion, Entidad: "sucursal", EntidadID: &id,
		IP: m.IP, UserAgent: m.UserAgent, Datos: datos,
	}
}

// Resolver decide en qué sucursal crea o importa un usuario de la cuenta: la
// pedida o, sin ella, la principal. Tiene que ser de su cuenta y estar entre
// las que puede ver. La usan productos y stock.
func Resolver(ctx context.Context, q *db.Queries, actor auth.Sesion, pedida *int64) (int64, error) {
	if actor.ProveedorID == nil {
		return 0, auth.ErrNoEncontrado
	}
	f, err := q.SucursalDeCuenta(ctx, db.SucursalDeCuentaParams{ProveedorID: *actor.ProveedorID, ID: opcional(pedida)})
	if database.NoEncontrado(err) {
		return 0, validacion.Nuevo("sucursal_id", "La sucursal no existe")
	}
	if err != nil {
		return 0, err
	}
	if _, err := actor.SucursalesVisibles(&f.ID); err != nil {
		if pedida == nil {
			return 0, validacion.Nuevo("sucursal_id", "Elige la sucursal")
		}
		return 0, validacion.Nuevo("sucursal_id", "La sucursal no existe")
	}
	return f.ID, nil
}
