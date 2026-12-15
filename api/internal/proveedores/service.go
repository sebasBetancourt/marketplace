// Package proveedores: administración de las distribuidoras (superadmin) y
// "Mi distribuidora" (cada proveedor edita sus datos y la visibilidad de sus
// precios).
//
// Suspender una distribuidora la saca de la tienda al instante (el catálogo
// solo muestra distribuidoras verificadas), deja sus productos "no
// disponibles" en los carritos y le impide recibir pedidos nuevos. Los
// pedidos abiertos siguen su curso.
package proveedores

import (
	"context"
	"strings"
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
	maxNombre    = 200
	maxNIT       = 30
	maxCiudad    = 100
	maxDireccion = 300
	maxEmail     = 254
	maxMotivo    = 500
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

type Fila struct {
	ID                 int64                 `json:"id"`
	Nombre             string                `json:"nombre"`
	Slug               string                `json:"slug"`
	Ciudad             string                `json:"ciudad"`
	Estado             db.EstadoProveedor    `json:"estado"`
	VisibilidadPrecios db.VisibilidadPrecios `json:"visibilidad_precios"`
	CreadoEn           time.Time             `json:"creado_en"`
	ProductosActivos   int64                 `json:"productos_activos"`
	Pedidos            int64                 `json:"pedidos"`
	Usuarios           int64                 `json:"usuarios"`
}

type Filtro struct {
	Estado   *db.EstadoProveedor
	Busqueda string
	Limite   int32
	Desde    int32
}

func (s *Service) Listar(ctx context.Context, f Filtro) ([]Fila, int64, map[db.EstadoProveedor]int64, error) {
	texto, err := validacion.Texto("q", f.Busqueda, 100, false)
	if err != nil {
		return nil, 0, nil, err
	}
	busqueda := pgtype.Text{String: validacion.EscaparLike(texto), Valid: texto != ""}
	estado := db.NullEstadoProveedor{}
	if f.Estado != nil {
		estado = db.NullEstadoProveedor{EstadoProveedor: *f.Estado, Valid: true}
	}
	filas, err := s.q.ListarProveedoresAdmin(ctx, db.ListarProveedoresAdminParams{
		Estado: estado, Busqueda: busqueda, Limite: f.Limite, Desplazamiento: f.Desde,
	})
	if err != nil {
		return nil, 0, nil, err
	}
	total, err := s.q.ContarProveedoresAdmin(ctx, db.ContarProveedoresAdminParams{Estado: estado, Busqueda: busqueda})
	if err != nil {
		return nil, 0, nil, err
	}
	conteos, err := s.q.ContarProveedoresPorEstado(ctx)
	if err != nil {
		return nil, 0, nil, err
	}
	porEstado := map[db.EstadoProveedor]int64{}
	for _, c := range conteos {
		porEstado[c.Estado] = c.Cantidad
	}
	res := make([]Fila, len(filas))
	for i, p := range filas {
		res[i] = Fila{
			ID: p.ID, Nombre: p.Nombre, Slug: p.Slug, Ciudad: p.Ciudad, Estado: p.Estado,
			VisibilidadPrecios: p.VisibilidadPrecios, CreadoEn: p.CreadoEn.Time,
			ProductosActivos: p.ProductosActivos, Pedidos: p.Pedidos, Usuarios: p.Usuarios,
		}
	}
	return res, total, porEstado, nil
}

type Suspension struct {
	En     time.Time `json:"en"`
	Motivo *string   `json:"motivo"`
	Por    *string   `json:"por"`
}

type Detalle struct {
	ID                 int64                 `json:"id"`
	Nombre             string                `json:"nombre"`
	Slug               string                `json:"slug"`
	NIT                *string               `json:"nit"`
	Ciudad             string                `json:"ciudad"`
	Direccion          *string               `json:"direccion"`
	WhatsApp           *string               `json:"whatsapp"`
	Email              *string               `json:"email"`
	Estado             db.EstadoProveedor    `json:"estado"`
	VisibilidadPrecios db.VisibilidadPrecios `json:"visibilidad_precios"`
	CreadoEn           time.Time             `json:"creado_en"`
	ActualizadoEn      time.Time             `json:"actualizado_en"`
	Suspension         *Suspension           `json:"suspension"`
	ProductosActivos   int64                 `json:"productos_activos"`
	Pedidos            int64                 `json:"pedidos"`
	Usuarios           int64                 `json:"usuarios"`
	Clientes           int64                 `json:"clientes"`
}

func (s *Service) Obtener(ctx context.Context, id int64) (Detalle, error) {
	p, err := s.q.ObtenerProveedorAdmin(ctx, id)
	if database.NoEncontrado(err) {
		return Detalle{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return Detalle{}, err
	}
	d := Detalle{
		ID: p.ID, Nombre: p.Nombre, Slug: p.Slug, NIT: ptrTexto(p.Nit), Ciudad: p.Ciudad,
		Direccion: ptrTexto(p.Direccion), WhatsApp: ptrTexto(p.Whatsapp), Email: ptrTexto(p.Email),
		Estado: p.Estado, VisibilidadPrecios: p.VisibilidadPrecios,
		CreadoEn: p.CreadoEn.Time, ActualizadoEn: p.ActualizadoEn.Time,
		ProductosActivos: p.ProductosActivos, Pedidos: p.Pedidos, Usuarios: p.Usuarios, Clientes: p.Clientes,
	}
	if p.SuspendidoEn.Valid {
		d.Suspension = &Suspension{En: p.SuspendidoEn.Time, Motivo: ptrTexto(p.MotivoSuspension), Por: ptrTexto(p.SuspendidoPorNombre)}
	}
	return d, nil
}

// Mia es "Mi distribuidora": la de la sesión.
func (s *Service) Mia(ctx context.Context, actor auth.Sesion) (Detalle, error) {
	if actor.ProveedorID == nil {
		return Detalle{}, auth.ErrNoEncontrado
	}
	return s.Obtener(ctx, *actor.ProveedorID)
}

type Datos struct {
	Nombre             string
	NIT                string
	Ciudad             string
	Direccion          string
	WhatsApp           string
	Email              string
	VisibilidadPrecios db.VisibilidadPrecios
}

func (s *Service) Editar(ctx context.Context, actor auth.Sesion, id int64, in Datos, m auth.Meta) (Detalle, error) {
	antes, err := s.Obtener(ctx, id)
	if err != nil {
		return Detalle{}, err
	}
	campos := []struct {
		nombre      string
		valor       *string
		maximo      int
		obligatorio bool
	}{
		{"nombre", &in.Nombre, maxNombre, true},
		{"nit", &in.NIT, maxNIT, false},
		{"ciudad", &in.Ciudad, maxCiudad, true},
		{"direccion", &in.Direccion, maxDireccion, false},
		{"whatsapp", &in.WhatsApp, 30, false},
		{"email", &in.Email, maxEmail, false},
	}
	for _, c := range campos {
		if *c.valor, err = validacion.Texto(c.nombre, *c.valor, c.maximo, c.obligatorio); err != nil {
			return Detalle{}, err
		}
	}
	if in.WhatsApp != "" {
		if in.WhatsApp, err = s.auth.NormalizarTelefono(in.WhatsApp); err != nil {
			return Detalle{}, validacion.Nuevo("whatsapp", "Número de WhatsApp inválido")
		}
	}
	if in.Email != "" && !strings.Contains(in.Email, "@") {
		return Detalle{}, validacion.Nuevo("email", "Email inválido")
	}
	if !in.VisibilidadPrecios.Valid() {
		return Detalle{}, validacion.Nuevo("visibilidad_precios", "Elige quién ve tus precios")
	}

	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		if err := q.ActualizarProveedor(ctx, db.ActualizarProveedorParams{
			ID: id, Nombre: in.Nombre, Nit: texto(in.NIT), Ciudad: in.Ciudad, Direccion: texto(in.Direccion),
			Whatsapp: texto(in.WhatsApp), Email: texto(strings.ToLower(in.Email)), VisibilidadPrecios: in.VisibilidadPrecios,
		}); err != nil {
			return auth.ErrorDeGuardado(err)
		}
		// Puente hasta el paso 4: la tienda lee los datos de vendedor de la cuenta.
		if err := q.SincronizarPrincipalDesdeProveedor(ctx, id); err != nil {
			return err
		}
		cambios := map[string]any{}
		if antes.VisibilidadPrecios != in.VisibilidadPrecios {
			cambios["visibilidad_precios"] = map[string]any{"antes": antes.VisibilidadPrecios, "ahora": in.VisibilidadPrecios}
		}
		if antes.Nombre != in.Nombre {
			cambios["nombre"] = map[string]any{"antes": antes.Nombre, "ahora": in.Nombre}
		}
		s.audit.RegistrarCon(ctx, q, evento(actor, id, auditoria.ProveedorEditado, m, cambios))
		return nil
	})
	if err != nil {
		return Detalle{}, err
	}
	return s.Obtener(ctx, id)
}

func (s *Service) EditarMia(ctx context.Context, actor auth.Sesion, in Datos, m auth.Meta) (Detalle, error) {
	if actor.ProveedorID == nil {
		return Detalle{}, auth.ErrNoEncontrado
	}
	return s.Editar(ctx, actor, *actor.ProveedorID, in, m)
}

func (s *Service) Suspender(ctx context.Context, actor auth.Sesion, id int64, motivo string, m auth.Meta) (Detalle, error) {
	motivo, err := validacion.Texto("motivo", motivo, maxMotivo, true)
	if err != nil {
		return Detalle{}, err
	}
	if _, err := s.Obtener(ctx, id); err != nil {
		return Detalle{}, err
	}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		n, err := q.SuspenderProveedor(ctx, db.SuspenderProveedorParams{
			ID: id, SuspendidoPor: pgtype.Int8{Int64: actor.UsuarioID, Valid: true}, Motivo: texto(motivo),
		})
		if err != nil {
			return err
		}
		if n == 0 {
			return validacion.Nuevo("estado", "La distribuidora ya está suspendida")
		}
		s.audit.RegistrarCon(ctx, q, evento(actor, id, auditoria.ProveedorSuspendido, m, map[string]any{"motivo": motivo}))
		return nil
	})
	if err != nil {
		return Detalle{}, err
	}
	return s.Obtener(ctx, id)
}

func (s *Service) Reactivar(ctx context.Context, actor auth.Sesion, id int64, m auth.Meta) (Detalle, error) {
	if _, err := s.Obtener(ctx, id); err != nil {
		return Detalle{}, err
	}
	err := database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		n, err := q.ReactivarProveedor(ctx, id)
		if err != nil {
			return err
		}
		if n == 0 {
			return validacion.Nuevo("estado", "La distribuidora no está suspendida")
		}
		s.audit.RegistrarCon(ctx, q, evento(actor, id, auditoria.ProveedorReactivado, m, nil))
		return nil
	})
	if err != nil {
		return Detalle{}, err
	}
	return s.Obtener(ctx, id)
}

func evento(actor auth.Sesion, proveedorID int64, accion string, m auth.Meta, datos map[string]any) auditoria.Evento {
	return auditoria.Evento{
		UsuarioID: &actor.UsuarioID, ProveedorID: &proveedorID, Accion: accion,
		Entidad: "proveedor", EntidadID: &proveedorID, IP: m.IP, UserAgent: m.UserAgent, Datos: datos,
	}
}

func texto(s string) pgtype.Text {
	return pgtype.Text{String: s, Valid: s != ""}
}

func ptrTexto(v pgtype.Text) *string {
	if !v.Valid {
		return nil
	}
	return &v.String
}
