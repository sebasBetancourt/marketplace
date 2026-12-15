package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"net/http"
	"slices"
	"time"

	"github.com/sebasBetancourt/marketplace/api/internal/db"
)

const NombreCookie = "sesion"

// Tiempos de la tarjeta por rol: cuánto dura como máximo y cuánto aguanta sin uso.
type duracion struct {
	maxima      time.Duration
	inactividad time.Duration
}

var duracionPorRol = map[db.RolUsuario]duracion{
	db.RolUsuarioSuperadmin:      {maxima: 12 * time.Hour, inactividad: 30 * time.Minute},
	db.RolUsuarioProveedor:       {maxima: 12 * time.Hour, inactividad: 2 * time.Hour},
	db.RolUsuarioOperadorPedidos: {maxima: 10 * time.Hour, inactividad: 1 * time.Hour},
	db.RolUsuarioCliente:         {maxima: 30 * 24 * time.Hour, inactividad: 7 * 24 * time.Hour},
}

// Mientras falta el código 2FA la sesión es una pre-tarjeta de pocos minutos.
const duracionPendiente2FA = 5 * time.Minute

// Cada cuánto se actualiza ultimo_uso_en, para no escribir en cada petición.
const intervaloTocarSesion = time.Minute

// Qué roles entran por cada canal.
var rolesPorCanal = map[db.CanalSesion][]db.RolUsuario{
	db.CanalSesionDashboard: {db.RolUsuarioSuperadmin, db.RolUsuarioProveedor, db.RolUsuarioOperadorPedidos},
	db.CanalSesionTienda:    {db.RolUsuarioCliente},
}

// Sesion es lo que el middleware deja en el contexto de cada petición autenticada.
type Sesion struct {
	ID          int64
	UsuarioID   int64
	Nombre      string
	Rol         db.RolUsuario
	ProveedorID *int64 // nil para superadmin, cliente y operador sin distribuidora
	ClienteID   *int64
	Canal       db.CanalSesion

	// Tras un reset de contraseña por un administrador: hasta cambiarla, la
	// sesión solo sirve para /auth/me, /auth/password y /auth/logout.
	DebeCambiarPassword bool

	// Miembro del equipo con perfil: sus permisos reemplazan los fijos del rol.
	TienePerfil    bool
	PermisosPerfil []Permiso
	// Sucursales a las que tiene acceso. Vacío = todas las de su cuenta.
	Sucursales []int64
}

// conPerfil: solo el equipo de una cuenta (operador_pedidos con proveedor) usa
// perfiles. El dueño, el superadmin y la ferretería siguen con su rol.
func (s Sesion) conPerfil() bool {
	return s.TienePerfil && s.Rol == db.RolUsuarioOperadorPedidos && s.ProveedorID != nil
}

func (s Sesion) Puede(p Permiso) bool {
	if s.conPerfil() {
		return slices.Contains(s.PermisosPerfil, p)
	}
	return Puede(s.Rol, p)
}

// Permisos efectivos de la sesión (los que ve el panel en /auth/me).
func (s Sesion) Permisos() []Permiso {
	if s.conPerfil() {
		return slices.Clone(s.PermisosPerfil)
	}
	return PermisosDe(s.Rol)
}

// SucursalesVisibles decide qué sucursales puede tocar la sesión.
//   - nil: todas las de su cuenta (o todas, si es de la plataforma).
//   - pedida != nil: solo esa, si está permitida; si no, ErrNoEncontrado
//     (como con otra cuenta: no se revela que existe).
//
// Que la sucursal sea de la cuenta lo garantiza cada consulta, que filtra
// también por proveedor_id.
func (s Sesion) SucursalesVisibles(pedida *int64) ([]int64, error) {
	if pedida == nil {
		if len(s.Sucursales) == 0 || s.Rol != db.RolUsuarioOperadorPedidos {
			return nil, nil
		}
		return slices.Clone(s.Sucursales), nil
	}
	if s.Rol == db.RolUsuarioOperadorPedidos && len(s.Sucursales) > 0 && !slices.Contains(s.Sucursales, *pedida) {
		return nil, ErrNoEncontrado
	}
	return []int64{*pedida}, nil
}

type claveContexto struct{}

func conSesion(ctx context.Context, s Sesion) context.Context {
	return context.WithValue(ctx, claveContexto{}, s)
}

// SesionDe devuelve la sesión de la petición. ok es false si es anónima.
func SesionDe(ctx context.Context) (Sesion, bool) {
	s, ok := ctx.Value(claveContexto{}).(Sesion)
	return s, ok
}

// nuevoToken devuelve el token para la cookie y su hash para la base de datos.
// El token en claro nunca se guarda.
func nuevoToken() (token string, hash []byte, err error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", nil, err
	}
	token = base64.RawURLEncoding.EncodeToString(b)
	return token, hashToken(token), nil
}

func hashToken(token string) []byte {
	h := sha256.Sum256([]byte(token))
	return h[:]
}

type cookies struct {
	segura bool // Secure: solo HTTPS. Apagado únicamente en desarrollo.
}

func (c cookies) poner(w http.ResponseWriter, token string, expira time.Time) {
	http.SetCookie(w, &http.Cookie{
		Name:     NombreCookie,
		Value:    token,
		Path:     "/",
		Expires:  expira,
		HttpOnly: true,                 // JavaScript no la puede leer: un XSS no roba la sesión
		Secure:   c.segura,             //
		SameSite: http.SameSiteLaxMode, // no viaja en POST/DELETE desde otros sitios (CSRF)
	})
}

func (c cookies) borrar(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name:     NombreCookie,
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   c.segura,
		SameSite: http.SameSiteLaxMode,
	})
}
