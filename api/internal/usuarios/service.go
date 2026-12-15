// Package usuarios administra las cuentas: listar, crear, editar, cambiar rol,
// activar o desactivar, resetear contraseña y cerrar sesiones de otros.
//
// Alcance: el superadmin administra a todos. Un proveedor administra solo a los
// usuarios proveedor y operador_pedidos de su propia distribuidora. Nadie puede
// cambiarse el rol ni desactivarse a sí mismo, y la plataforma nunca se queda
// sin un superadmin activo.
package usuarios

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

var (
	ErrSobreSiMismo      = errors.New("no puedes hacer esto sobre tu propia cuenta")
	ErrUltimoSuperadmin  = errors.New("debe quedar al menos un superadmin activo")
	ErrRolNoAsignable    = errors.New("no puedes asignar ese rol")
	errNoEncontrado      = auth.ErrNoEncontrado
	todosLosRoles        = []db.RolUsuario{db.RolUsuarioSuperadmin, db.RolUsuarioProveedor, db.RolUsuarioOperadorPedidos, db.RolUsuarioCliente}
	rolesEquipoProveedor = []db.RolUsuario{db.RolUsuarioProveedor, db.RolUsuarioOperadorPedidos}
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

// Usuario es la vista de una cuenta para quien la administra. No incluye
// contraseña ni secretos.
type Usuario struct {
	ID                  int64
	Nombre              string
	Email               *string
	Telefono            *string
	Rol                 db.RolUsuario
	ProveedorID         *int64
	ClienteID           *int64
	Activo              bool
	DosPasos            bool
	DebeCambiarPassword bool
	UltimoAccesoEn      *time.Time
	CreadoEn            time.Time
	PerfilID            *int64
	PerfilNombre        *string
	Sucursales          []int64 // vacío = todas las de su cuenta
}

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

type Rol struct {
	Rol         db.RolUsuario
	Descripcion string
	Canal       db.CanalSesion
	Permisos    []auth.Permiso
	Asignable   bool // si quien pregunta puede asignar este rol
}

var descripciones = map[db.RolUsuario]string{
	db.RolUsuarioSuperadmin:      "Administra toda la plataforma",
	db.RolUsuarioProveedor:       "Administra su distribuidora: productos, stock, pedidos y su equipo",
	db.RolUsuarioOperadorPedidos: "Equipo: usa los módulos y sucursales que le asigne el dueño (sin perfil, gestiona pedidos)",
	db.RolUsuarioCliente:         "Ferretería que compra en la tienda",
}

func (s *Service) Roles(actor auth.Sesion) []Rol {
	res := make([]Rol, len(todosLosRoles))
	for i, r := range todosLosRoles {
		canal := db.CanalSesionDashboard
		if r == db.RolUsuarioCliente {
			canal = db.CanalSesionTienda
		}
		res[i] = Rol{
			Rol: r, Descripcion: descripciones[r], Canal: canal,
			Permisos: auth.PermisosDe(r), Asignable: slices.Contains(rolesAsignables(actor), r),
		}
	}
	return res
}

func rolesAsignables(actor auth.Sesion) []db.RolUsuario {
	switch actor.Rol {
	case db.RolUsuarioSuperadmin:
		return todosLosRoles
	case db.RolUsuarioProveedor:
		return rolesEquipoProveedor
	}
	return nil
}

// ---------------------------------------------------------------------------
// Consultas
// ---------------------------------------------------------------------------

type Filtro struct {
	Rol         *db.RolUsuario
	ProveedorID *int64
	Activo      *bool
	Busqueda    string
	Limite      int32
	Desde       int32
}

func (s *Service) Listar(ctx context.Context, actor auth.Sesion, f Filtro) ([]Usuario, int64, error) {
	roles := rolesAsignables(actor)
	if f.Rol != nil {
		if !slices.Contains(roles, *f.Rol) {
			return []Usuario{}, 0, nil
		}
		roles = []db.RolUsuario{*f.Rol}
	}
	// Un proveedor solo ve su distribuidora, diga lo que diga el filtro.
	if actor.Rol == db.RolUsuarioProveedor {
		f.ProveedorID = actor.ProveedorID
	}

	rolesTexto := make([]string, len(roles))
	for i, r := range roles {
		rolesTexto[i] = string(r)
	}
	texto, err := validacion.Texto("q", f.Busqueda, 100, false)
	if err != nil {
		return nil, 0, err
	}
	// La búsqueda va como parámetro (sin riesgo de inyección SQL); además se
	// escapan % y _ para que se busquen como texto y no como comodines.
	busqueda := pgtype.Text{String: validacion.EscaparLike(texto), Valid: texto != ""}
	activo := pgtype.Bool{}
	if f.Activo != nil {
		activo = pgtype.Bool{Bool: *f.Activo, Valid: true}
	}

	filas, err := s.q.ListarUsuarios(ctx, db.ListarUsuariosParams{
		Roles: rolesTexto, ProveedorID: pgInt8(f.ProveedorID), Activo: activo, Busqueda: busqueda,
		Limite: f.Limite, Desplazamiento: f.Desde,
	})
	if err != nil {
		return nil, 0, err
	}
	total, err := s.q.ContarUsuarios(ctx, db.ContarUsuariosParams{
		Roles: rolesTexto, ProveedorID: pgInt8(f.ProveedorID), Activo: activo, Busqueda: busqueda,
	})
	if err != nil {
		return nil, 0, err
	}

	res := make([]Usuario, len(filas))
	for i, f := range filas {
		res[i] = desdeFila(db.ObtenerUsuarioDetalleRow(f))
	}
	return res, total, nil
}

// Obtener devuelve el usuario si está en el alcance de quien pregunta. Si no
// lo está, responde "no encontrado" para no revelar que existe.
func (s *Service) Obtener(ctx context.Context, actor auth.Sesion, id int64) (Usuario, error) {
	fila, err := s.q.ObtenerUsuarioDetalle(ctx, id)
	if database.NoEncontrado(err) {
		return Usuario{}, errNoEncontrado
	}
	if err != nil {
		return Usuario{}, err
	}
	u := desdeFila(fila)
	if !enAlcance(actor, u) {
		return Usuario{}, errNoEncontrado
	}
	return u, nil
}

// ---------------------------------------------------------------------------
// Cambios
// ---------------------------------------------------------------------------

type Nuevo struct {
	Nombre      string
	Email       string
	Telefono    string
	Password    string
	Rol         db.RolUsuario
	ProveedorID *int64
	ClienteID   *int64
}

func (s *Service) Crear(ctx context.Context, actor auth.Sesion, in Nuevo, m auth.Meta) (Usuario, error) {
	if actor.Rol == db.RolUsuarioProveedor {
		// El equipo del proveedor siempre queda en su distribuidora.
		in.ProveedorID, in.ClienteID = actor.ProveedorID, nil
	}
	if err := validarPertenencia(actor, in.Rol, in.ProveedorID, in.ClienteID); err != nil {
		return Usuario{}, err
	}

	id, err := s.auth.CrearUsuario(ctx, auth.NuevoUsuario{
		Nombre: in.Nombre, Email: in.Email, Telefono: in.Telefono, Password: in.Password,
		Rol: in.Rol, ProveedorID: in.ProveedorID, ClienteID: in.ClienteID,
	}, &actor.UsuarioID, m)
	if err != nil {
		return Usuario{}, err
	}
	// Contraseña temporal: al entrar tiene que poner la suya.
	if err := s.q.ExigirCambioPassword(ctx, id); err != nil {
		return Usuario{}, err
	}
	return s.Obtener(ctx, actor, id)
}

type Datos struct {
	Nombre   string
	Email    string
	Telefono string
}

func (s *Service) Editar(ctx context.Context, actor auth.Sesion, id int64, in Datos, m auth.Meta) (Usuario, error) {
	u, err := s.Obtener(ctx, actor, id)
	if err != nil {
		return Usuario{}, err
	}
	nombre, err := validacion.Texto("nombre", in.Nombre, 120, true)
	if err != nil {
		return Usuario{}, err
	}
	email, tel, err := s.auth.NormalizarContacto(in.Email, in.Telefono)
	if err != nil {
		return Usuario{}, err
	}

	err = s.q.ActualizarDatosUsuario(ctx, db.ActualizarDatosUsuarioParams{
		ID: u.ID, Nombre: nombre, Email: texto(email), Telefono: texto(tel),
	})
	if err != nil {
		return Usuario{}, auth.ErrorDeGuardado(err)
	}
	s.registrar(ctx, actor, u, auditoria.UsuarioEditado, m, nil)
	return s.Obtener(ctx, actor, id)
}

// CambiarRol cierra todas las sesiones del usuario: con otro rol puede que
// tenga que entrar por otro canal (dashboard o tienda).
func (s *Service) CambiarRol(ctx context.Context, actor auth.Sesion, id int64, rol db.RolUsuario, proveedorID, clienteID *int64, m auth.Meta) (Usuario, error) {
	u, err := s.Obtener(ctx, actor, id)
	if err != nil {
		return Usuario{}, err
	}
	if u.ID == actor.UsuarioID {
		return Usuario{}, ErrSobreSiMismo
	}
	if actor.Rol == db.RolUsuarioProveedor {
		proveedorID, clienteID = actor.ProveedorID, nil
	}
	if err := validarPertenencia(actor, rol, proveedorID, clienteID); err != nil {
		return Usuario{}, err
	}

	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		if u.Rol == db.RolUsuarioSuperadmin && rol != db.RolUsuarioSuperadmin {
			if err := s.quedaOtroSuperadmin(ctx, q); err != nil {
				return err
			}
		}
		err := q.CambiarRolUsuario(ctx, db.CambiarRolUsuarioParams{
			ID: u.ID, Rol: rol, ProveedorID: pgInt8(proveedorID), ClienteID: pgInt8(clienteID),
		})
		if err != nil {
			return auth.ErrorDeGuardado(err)
		}
		// El perfil y las sucursales son de una cuenta y del rol de equipo.
		if rol != db.RolUsuarioOperadorPedidos || !mismoID(proveedorID, u.ProveedorID) {
			if err := q.AsignarPerfilUsuario(ctx, db.AsignarPerfilUsuarioParams{ID: u.ID}); err != nil {
				return err
			}
			if err := q.QuitarSucursalesUsuario(ctx, u.ID); err != nil {
				return err
			}
		}
		s.registrarCon(ctx, q, actor, u, auditoria.UsuarioRol, m, map[string]any{"antes": u.Rol, "despues": rol})
		return nil
	})
	if err != nil {
		return Usuario{}, err
	}
	if _, err := s.auth.RevocarSesionesDeUsuario(ctx, actor, u.ID, m); err != nil {
		return Usuario{}, err
	}
	return s.Obtener(ctx, actor, id)
}

// CambiarActivo activa o desactiva la cuenta. Al desactivar se cierran todas
// sus sesiones (la tarjeta deja de abrir al instante).
func (s *Service) CambiarActivo(ctx context.Context, actor auth.Sesion, id int64, activo bool, m auth.Meta) (Usuario, error) {
	u, err := s.Obtener(ctx, actor, id)
	if err != nil {
		return Usuario{}, err
	}
	if u.ID == actor.UsuarioID {
		return Usuario{}, ErrSobreSiMismo
	}

	accion := auditoria.UsuarioActivado
	if !activo {
		accion = auditoria.UsuarioDesactivado
	}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		if !activo && u.Rol == db.RolUsuarioSuperadmin && u.Activo {
			if err := s.quedaOtroSuperadmin(ctx, q); err != nil {
				return err
			}
		}
		if err := q.CambiarActivoUsuario(ctx, db.CambiarActivoUsuarioParams{ID: u.ID, Activo: activo}); err != nil {
			return err
		}
		s.registrarCon(ctx, q, actor, u, accion, m, nil)
		return nil
	})
	if err != nil {
		return Usuario{}, err
	}
	if !activo {
		if _, err := s.auth.RevocarSesionesDeUsuario(ctx, actor, u.ID, m); err != nil {
			return Usuario{}, err
		}
	}
	return s.Obtener(ctx, actor, id)
}

// ResetearPassword pone una contraseña temporal, cierra todas las sesiones del
// usuario y lo obliga a cambiarla al entrar. Para la propia cuenta se usa
// POST /auth/password.
func (s *Service) ResetearPassword(ctx context.Context, actor auth.Sesion, id int64, temporal string, m auth.Meta) error {
	u, err := s.Obtener(ctx, actor, id)
	if err != nil {
		return err
	}
	if u.ID == actor.UsuarioID {
		return ErrSobreSiMismo
	}
	if err := auth.ValidarPassword(temporal); err != nil {
		return validacion.Nuevo("password_temporal", err.Error())
	}
	hash, err := auth.HashPassword(temporal)
	if err != nil {
		return err
	}
	if err := s.q.ResetearPassword(ctx, db.ResetearPasswordParams{ID: u.ID, PasswordHash: hash}); err != nil {
		return err
	}
	s.registrar(ctx, actor, u, auditoria.PasswordReseteado, m, nil)
	_, err = s.auth.RevocarSesionesDeUsuario(ctx, actor, u.ID, m)
	return err
}

// RevocarSesiones es la recepción anulando todas las tarjetas de alguien.
func (s *Service) RevocarSesiones(ctx context.Context, actor auth.Sesion, id int64, m auth.Meta) (int64, error) {
	u, err := s.Obtener(ctx, actor, id)
	if err != nil {
		return 0, err
	}
	return s.auth.RevocarSesionesDeUsuario(ctx, actor, u.ID, m)
}

// Desactivar2FA es para quien perdió el celular con la app autenticadora.
func (s *Service) Desactivar2FA(ctx context.Context, actor auth.Sesion, id int64, m auth.Meta) error {
	u, err := s.Obtener(ctx, actor, id)
	if err != nil {
		return err
	}
	return s.auth.DesactivarTOTPDeUsuario(ctx, actor, u.ID, m)
}

// ---------------------------------------------------------------------------
// Reglas
// ---------------------------------------------------------------------------

func enAlcance(actor auth.Sesion, u Usuario) bool {
	switch actor.Rol {
	case db.RolUsuarioSuperadmin:
		return true
	case db.RolUsuarioProveedor:
		return actor.ProveedorID != nil && u.ProveedorID != nil && *u.ProveedorID == *actor.ProveedorID &&
			slices.Contains(rolesEquipoProveedor, u.Rol)
	}
	return false
}

// validarPertenencia revisa que el rol sea asignable por quien lo pide y que
// venga con la distribuidora o cliente que le corresponde.
func validarPertenencia(actor auth.Sesion, rol db.RolUsuario, proveedorID, clienteID *int64) error {
	if !rol.Valid() {
		return validacion.Nuevo("rol", "Rol inválido")
	}
	if !slices.Contains(rolesAsignables(actor), rol) {
		return validacion.Nuevo("rol", ErrRolNoAsignable.Error())
	}
	switch rol {
	case db.RolUsuarioSuperadmin:
		if proveedorID != nil || clienteID != nil {
			return validacion.Nuevo("rol", "Un superadmin no pertenece a una distribuidora ni a un cliente")
		}
	case db.RolUsuarioProveedor:
		if proveedorID == nil {
			return validacion.Nuevo("proveedor_id", "Indica la distribuidora")
		}
		if clienteID != nil {
			return validacion.Nuevo("cliente_id", "Un usuario de distribuidora no pertenece a un cliente")
		}
	case db.RolUsuarioOperadorPedidos:
		// Sin distribuidora es un operador de la plataforma: ve los pedidos de todas.
		if clienteID != nil {
			return validacion.Nuevo("cliente_id", "Un operador no pertenece a un cliente")
		}
	case db.RolUsuarioCliente:
		if clienteID == nil {
			return validacion.Nuevo("cliente_id", "Indica la ferretería")
		}
		if proveedorID != nil {
			return validacion.Nuevo("proveedor_id", "Un cliente no pertenece a una distribuidora")
		}
	}
	return nil
}

// quedaOtroSuperadmin se llama dentro de la transacción del cambio, antes de
// quitarle el rol o desactivar a un superadmin.
func (s *Service) quedaOtroSuperadmin(ctx context.Context, q *db.Queries) error {
	ids, err := q.BloquearSuperadminsActivos(ctx)
	if err != nil {
		return err
	}
	if len(ids) <= 1 {
		return ErrUltimoSuperadmin
	}
	return nil
}

func (s *Service) registrar(ctx context.Context, actor auth.Sesion, u Usuario, accion string, m auth.Meta, datos map[string]any) {
	s.registrarCon(ctx, s.q, actor, u, accion, m, datos)
}

func (s *Service) registrarCon(ctx context.Context, q *db.Queries, actor auth.Sesion, u Usuario, accion string, m auth.Meta, datos map[string]any) {
	s.audit.RegistrarCon(ctx, q, auditoria.Evento{
		UsuarioID: &actor.UsuarioID, ProveedorID: u.ProveedorID, Accion: accion,
		Entidad: "usuario", EntidadID: &u.ID, IP: m.IP, UserAgent: m.UserAgent, Datos: datos,
	})
}

func desdeFila(f db.ObtenerUsuarioDetalleRow) Usuario {
	u := Usuario{
		ID: f.ID, Nombre: f.Nombre, Rol: f.Rol, Activo: f.Activo, DosPasos: f.DosPasos,
		DebeCambiarPassword: f.DebeCambiarPassword, CreadoEn: f.CreadoEn.Time,
		ProveedorID: ptrInt8(f.ProveedorID), ClienteID: ptrInt8(f.ClienteID),
		PerfilID: ptrInt8(f.PerfilID), Sucursales: f.Sucursales,
	}
	if f.PerfilNombre.Valid {
		u.PerfilNombre = &f.PerfilNombre.String
	}
	if f.Email.Valid {
		u.Email = &f.Email.String
	}
	if f.Telefono.Valid {
		u.Telefono = &f.Telefono.String
	}
	if f.UltimoAccesoEn.Valid {
		u.UltimoAccesoEn = &f.UltimoAccesoEn.Time
	}
	return u
}

func pgInt8(v *int64) pgtype.Int8 {
	if v == nil {
		return pgtype.Int8{}
	}
	return pgtype.Int8{Int64: *v, Valid: true}
}

func ptrInt8(v pgtype.Int8) *int64 {
	if !v.Valid {
		return nil
	}
	return &v.Int64
}

func texto(s string) pgtype.Text {
	return pgtype.Text{String: s, Valid: s != ""}
}
