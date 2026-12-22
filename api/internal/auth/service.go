// Package auth maneja el acceso: login con email o celular, 2FA con TOTP,
// sesiones ("tarjetas") con expiración por rol, revocación y permisos.
// El diseño está en docs/auth.md.
package auth

import (
	"context"
	"errors"
	"fmt"
	"net/netip"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/cifrado"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/slug"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/telefono"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

// Bloqueo por intentos fallidos: como máximo 5 fallos por cuenta y 20 por IP
// en una ventana móvil de 15 minutos. Los códigos 2FA errados también cuentan.
const (
	ventanaIntentos = 15 * time.Minute
	maxFallosCuenta = 5
	maxFallosIP     = 20

	// Registros de ferreterías: como máximo 5 por IP por hora. Es holgado para
	// una red compartida (los operadores móviles ponen a muchos clientes detrás
	// de la misma IP) y frena a quien crea cuentas falsas con un script.
	ventanaRegistros = time.Hour
	maxRegistrosIP   = 5

	// Largos máximos de los textos libres.
	maxNombre        = 120
	maxRazonSocial   = 200
	maxNIT           = 30
	maxCiudad        = 100
	maxDireccion     = 300
	maxEmail         = 254
	maxTelefono      = 30
	maxIdentificador = 254
)

var (
	ErrCredencialesInvalidas = errors.New("credenciales inválidas")
	ErrCuentaInactiva        = errors.New("cuenta desactivada")
	ErrCanalNoPermitido      = errors.New("esta cuenta no puede ingresar por este canal")
	ErrSesionInvalida        = errors.New("sesión inválida o vencida")
	ErrCodigoInvalido        = errors.New("código inválido")
	Err2FAYaActivo           = errors.New("la verificación en dos pasos ya está activa")
	Err2FANoConfigurado      = errors.New("primero hay que configurar la verificación en dos pasos")
	Err2FANoActivo           = errors.New("la verificación en dos pasos no está activa")
	ErrNoEncontrado          = errors.New("no encontrado")
	ErrPasswordActual        = errors.New("la contraseña actual no es correcta")
	ErrPasswordIgual         = errors.New("la contraseña nueva debe ser distinta a la actual")
	ErrCodigoRequerido       = errors.New("se necesita el código de verificación en dos pasos")
)

// BloqueadoError indica que hay que esperar antes de volver a intentar.
type BloqueadoError struct {
	Hasta   time.Time
	Mensaje string // opcional; si está vacío se habla de intentos fallidos
}

func (e *BloqueadoError) Error() string {
	if e.Mensaje != "" {
		return e.Mensaje
	}
	return "demasiados intentos fallidos"
}

// Meta son los datos de la petición que van a la sesión y a la auditoría.
type Meta struct {
	IP        *netip.Addr
	UserAgent string
}

type Service struct {
	pool     *pgxpool.Pool
	q        *db.Queries
	audit    *auditoria.Registrador
	cifrador cifrado.Cifrador
	tel      telefono.Normalizador
	ahora    func() time.Time
}

func NuevoService(pool *pgxpool.Pool, audit *auditoria.Registrador, c cifrado.Cifrador, tel telefono.Normalizador) *Service {
	return &Service{pool: pool, q: db.New(pool), audit: audit, cifrador: c, tel: tel, ahora: time.Now}
}

// ---------------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------------

type LoginInput struct {
	Identificador string // email o celular, como lo escribió la persona
	Password      string
	Canal         db.CanalSesion
}

type ResultadoLogin struct {
	Token       string
	Expira      time.Time
	Requiere2FA bool
	Usuario     db.ObtenerUsuarioRow
}

func (s *Service) Login(ctx context.Context, in LoginInput, m Meta) (ResultadoLogin, error) {
	if !in.Canal.Valid() {
		return ResultadoLogin{}, ErrCanalNoPermitido
	}

	identificador, usuario, encontrado, err := s.buscarUsuario(ctx, in.Identificador)
	if err != nil {
		return ResultadoLogin{}, err
	}

	// La cuenta se bloquea por usuario (no por lo que se escribió), así da
	// igual si el atacante alterna entre email y celular.
	clave := claveIntentos(identificador, usuario, encontrado)

	if err := s.verificarBloqueo(ctx, clave, m.IP); err != nil {
		s.audit.Registrar(ctx, auditoria.Evento{
			UsuarioID: idSi(encontrado, usuario.ID), Accion: auditoria.LoginBloqueado,
			Identificador: identificador, IP: m.IP, UserAgent: m.UserAgent,
		})
		return ResultadoLogin{}, err
	}

	// Si el usuario no existe se compara contra un hash falso, para que la
	// respuesta tarde lo mismo y no revele qué cuentas existen.
	hash := hashFalso
	if encontrado {
		hash = usuario.PasswordHash
	}
	ok, err := VerificarPassword(in.Password, hash)
	if err != nil {
		return ResultadoLogin{}, fmt.Errorf("verificando password: %w", err)
	}

	if !encontrado || !ok {
		s.registrarFallo(ctx, clave, m)
		s.audit.Registrar(ctx, auditoria.Evento{
			UsuarioID: idSi(encontrado, usuario.ID), Accion: auditoria.LoginFallido,
			Identificador: identificador, IP: m.IP, UserAgent: m.UserAgent,
		})
		return ResultadoLogin{}, ErrCredencialesInvalidas
	}

	// Desde aquí la contraseña es correcta: ya se puede decir por qué no entra.
	if !usuario.Activo {
		return ResultadoLogin{}, ErrCuentaInactiva
	}
	if !slices.Contains(rolesPorCanal[in.Canal], usuario.Rol) {
		return ResultadoLogin{}, ErrCanalNoPermitido
	}

	if usuario.TotpActivadoEn.Valid {
		// Falta el código: se entrega una pre-tarjeta que solo sirve para /auth/2fa.
		// No se registra el intento como exitoso hasta que el código sea correcto.
		token, expira, err := s.crearSesion(ctx, usuario.ID, in.Canal, true, duracionPendiente2FA, m)
		if err != nil {
			return ResultadoLogin{}, err
		}
		return ResultadoLogin{Token: token, Expira: expira, Requiere2FA: true}, nil
	}

	return s.completarLogin(ctx, usuario, in.Canal, identificador, m, false)
}

func (s *Service) completarLogin(ctx context.Context, u db.ObtenerUsuarioRow, canal db.CanalSesion, identificador string, m Meta, con2FA bool) (ResultadoLogin, error) {
	token, expira, err := s.crearSesion(ctx, u.ID, canal, false, duracionPorRol[u.Rol].maxima, m)
	if err != nil {
		return ResultadoLogin{}, err
	}
	s.registrarExito(ctx, claveUsuario(u.ID), m)
	if err := s.q.RegistrarUltimoAcceso(ctx, u.ID); err != nil {
		return ResultadoLogin{}, err
	}
	s.audit.Registrar(ctx, auditoria.Evento{
		UsuarioID: &u.ID, ProveedorID: ptrInt8(u.ProveedorID), Accion: auditoria.Login,
		Identificador: identificador, IP: m.IP, UserAgent: m.UserAgent,
		Datos: map[string]any{"canal": canal, "2fa": con2FA},
	})
	return ResultadoLogin{Token: token, Expira: expira, Usuario: u}, nil
}

// Verificar2FA cambia la pre-tarjeta por una tarjeta completa si el código es correcto.
func (s *Service) Verificar2FA(ctx context.Context, token, codigo string, m Meta) (ResultadoLogin, error) {
	fila, err := s.q.BuscarSesionPorToken(ctx, hashToken(token))
	if errors.Is(err, pgx.ErrNoRows) {
		return ResultadoLogin{}, ErrSesionInvalida
	}
	if err != nil {
		return ResultadoLogin{}, err
	}
	if !fila.Pendiente2fa || fila.RevocadaEn.Valid || !fila.ExpiraEn.Time.After(s.ahora()) {
		return ResultadoLogin{}, ErrSesionInvalida
	}

	clave := claveUsuario(fila.UsuarioID)
	if err := s.verificarBloqueo(ctx, clave, m.IP); err != nil {
		return ResultadoLogin{}, err
	}

	if err := s.comprobarCodigo(ctx, fila.UsuarioID, codigo); err != nil {
		if !errors.Is(err, ErrCodigoInvalido) {
			return ResultadoLogin{}, err
		}
		s.registrarFallo(ctx, clave, m)
		s.audit.Registrar(ctx, auditoria.Evento{
			UsuarioID: &fila.UsuarioID, Accion: auditoria.Login2FAFallido, IP: m.IP, UserAgent: m.UserAgent,
		})
		return ResultadoLogin{}, ErrCodigoInvalido
	}

	u, err := s.q.ObtenerUsuario(ctx, fila.UsuarioID)
	if err != nil {
		return ResultadoLogin{}, err
	}
	if !u.Activo {
		return ResultadoLogin{}, ErrCuentaInactiva
	}

	// Rotación: la pre-tarjeta se recodifica con un token nuevo.
	nuevo, hash, err := nuevoToken()
	if err != nil {
		return ResultadoLogin{}, err
	}
	expira := s.ahora().Add(duracionPorRol[u.Rol].maxima)
	filas, err := s.q.CompletarSesion2FA(ctx, db.CompletarSesion2FAParams{
		ID: fila.ID, TokenHash: hash, ExpiraEn: ts(expira),
	})
	if err != nil {
		return ResultadoLogin{}, err
	}
	if filas == 0 {
		return ResultadoLogin{}, ErrSesionInvalida
	}

	s.registrarExito(ctx, clave, m)
	if err := s.q.RegistrarUltimoAcceso(ctx, u.ID); err != nil {
		return ResultadoLogin{}, err
	}
	s.audit.Registrar(ctx, auditoria.Evento{
		UsuarioID: &u.ID, ProveedorID: ptrInt8(u.ProveedorID), Accion: auditoria.Login,
		IP: m.IP, UserAgent: m.UserAgent, Datos: map[string]any{"canal": fila.Canal, "2fa": true},
	})
	return ResultadoLogin{Token: nuevo, Expira: expira, Usuario: u}, nil
}

// ---------------------------------------------------------------------------
// Validación de la tarjeta en cada petición
// ---------------------------------------------------------------------------

// ValidarToken devuelve la sesión si la tarjeta sigue abriendo: no revocada,
// no vencida, sin exceder la inactividad del rol y con el usuario activo.
// pendiente2FA es true si solo sirve para completar el 2FA.
func (s *Service) ValidarToken(ctx context.Context, token string) (sesion Sesion, pendiente2FA bool, err error) {
	fila, err := s.q.BuscarSesionPorToken(ctx, hashToken(token))
	if errors.Is(err, pgx.ErrNoRows) {
		return Sesion{}, false, ErrSesionInvalida
	}
	if err != nil {
		return Sesion{}, false, err
	}

	ahora := s.ahora()
	if fila.RevocadaEn.Valid || !fila.ExpiraEn.Time.After(ahora) || !fila.Activo {
		return Sesion{}, false, ErrSesionInvalida
	}

	sesion = Sesion{
		ID:          fila.ID,
		UsuarioID:   fila.UsuarioID,
		Nombre:      fila.Nombre,
		Rol:         fila.Rol,
		ProveedorID: ptrInt8(fila.ProveedorID),
		ClienteID:   ptrInt8(fila.ClienteID),
		Canal:       fila.Canal,

		DebeCambiarPassword: fila.DebeCambiarPassword,
		TienePerfil:         fila.TienePerfil,
		Sucursales:          fila.Sucursales,
	}
	for _, p := range fila.PerfilPermisos {
		sesion.PermisosPerfil = append(sesion.PermisosPerfil, Permiso(p))
	}
	if fila.Pendiente2fa {
		return sesion, true, nil
	}

	inactiva := ahora.Sub(fila.UltimoUsoEn.Time)
	if inactiva > duracionPorRol[fila.Rol].inactividad {
		// Se anula para que deje de aparecer en "sesiones activas".
		_, _ = s.q.RevocarSesion(ctx, db.RevocarSesionParams{
			ID: fila.ID, UsuarioID: fila.UsuarioID, Motivo: texto("inactividad"),
		})
		return Sesion{}, false, ErrSesionInvalida
	}
	if inactiva > intervaloTocarSesion {
		if err := s.q.TocarSesion(ctx, fila.ID); err != nil {
			return Sesion{}, false, err
		}
	}
	return sesion, false, nil
}

// ---------------------------------------------------------------------------
// Sesiones activas
// ---------------------------------------------------------------------------

type SesionActiva struct {
	ID        int64
	Canal     db.CanalSesion
	IP        *netip.Addr
	UserAgent string
	CreadaEn  time.Time
	UltimoUso time.Time
	ExpiraEn  time.Time
	Actual    bool
}

func (s *Service) ListarSesiones(ctx context.Context, actual Sesion) ([]SesionActiva, error) {
	filas, err := s.q.ListarSesionesVigentes(ctx, actual.UsuarioID)
	if err != nil {
		return nil, err
	}
	limite := s.ahora().Add(-duracionPorRol[actual.Rol].inactividad)
	res := make([]SesionActiva, 0, len(filas))
	for _, f := range filas {
		if f.UltimoUsoEn.Time.Before(limite) {
			continue // vencida por inactividad aunque todavía no se haya anulado
		}
		res = append(res, SesionActiva{
			ID: f.ID, Canal: f.Canal, IP: f.Ip, UserAgent: f.UserAgent.String,
			CreadaEn: f.CreadoEn.Time, UltimoUso: f.UltimoUsoEn.Time, ExpiraEn: f.ExpiraEn.Time,
			Actual: f.ID == actual.ID,
		})
	}
	return res, nil
}

func (s *Service) Logout(ctx context.Context, actual Sesion, m Meta) error {
	return s.revocar(ctx, actual, actual.ID, "logout", auditoria.Logout, m)
}

// RevocarSesion cierra una sesión propia (por ejemplo, otro dispositivo).
func (s *Service) RevocarSesion(ctx context.Context, actual Sesion, id int64, m Meta) error {
	return s.revocar(ctx, actual, id, "revocada por el usuario", auditoria.SesionRevocada, m)
}

func (s *Service) revocar(ctx context.Context, actual Sesion, id int64, motivo, accion string, m Meta) error {
	filas, err := s.q.RevocarSesion(ctx, db.RevocarSesionParams{
		ID: id, UsuarioID: actual.UsuarioID, RevocadaPor: pgInt8(&actual.UsuarioID), Motivo: texto(motivo),
	})
	if err != nil {
		return err
	}
	if filas == 0 {
		return ErrNoEncontrado
	}
	s.audit.Registrar(ctx, auditoria.Evento{
		UsuarioID: &actual.UsuarioID, ProveedorID: actual.ProveedorID, Accion: accion,
		Entidad: "sesion", EntidadID: &id, IP: m.IP, UserAgent: m.UserAgent,
	})
	return nil
}

// CerrarOtrasSesiones deja abierta solo la sesión actual.
func (s *Service) CerrarOtrasSesiones(ctx context.Context, actual Sesion, m Meta) (int64, error) {
	n, err := s.q.RevocarSesionesUsuario(ctx, db.RevocarSesionesUsuarioParams{
		UsuarioID: actual.UsuarioID, RevocadaPor: pgInt8(&actual.UsuarioID),
		Motivo: texto("cerrar otras sesiones"), ExceptoID: pgInt8(&actual.ID),
	})
	if err != nil {
		return 0, err
	}
	s.audit.Registrar(ctx, auditoria.Evento{
		UsuarioID: &actual.UsuarioID, ProveedorID: actual.ProveedorID, Accion: auditoria.SesionesRevocadas,
		Entidad: "usuario", EntidadID: &actual.UsuarioID, IP: m.IP, UserAgent: m.UserAgent,
		Datos: map[string]any{"cantidad": n, "motivo": "cerrar otras sesiones"},
	})
	return n, nil
}

// RevocarSesionesDeUsuario es la recepción anulando todas las tarjetas de alguien.
// Requiere el permiso usuarios:administrar (lo valida el handler).
func (s *Service) RevocarSesionesDeUsuario(ctx context.Context, admin Sesion, usuarioID int64, m Meta) (int64, error) {
	n, err := s.q.RevocarSesionesUsuario(ctx, db.RevocarSesionesUsuarioParams{
		UsuarioID: usuarioID, RevocadaPor: pgInt8(&admin.UsuarioID), Motivo: texto("revocada por administrador"),
	})
	if err != nil {
		return 0, err
	}
	s.audit.Registrar(ctx, auditoria.Evento{
		UsuarioID: &admin.UsuarioID, Accion: auditoria.SesionesRevocadas,
		Entidad: "usuario", EntidadID: &usuarioID, IP: m.IP, UserAgent: m.UserAgent,
		Datos: map[string]any{"cantidad": n, "motivo": "revocada por administrador"},
	})
	return n, nil
}

// ---------------------------------------------------------------------------
// 2FA (TOTP)
// ---------------------------------------------------------------------------

// ConfigurarTOTP genera un secreto nuevo (sin activarlo) y devuelve la URL
// otpauth:// para mostrar como QR. Se activa con ActivarTOTP.
func (s *Service) ConfigurarTOTP(ctx context.Context, actual Sesion) (secretoBase32, url string, err error) {
	u, err := s.q.ObtenerUsuario(ctx, actual.UsuarioID)
	if err != nil {
		return "", "", err
	}
	if u.TotpActivadoEn.Valid {
		return "", "", Err2FAYaActivo
	}

	secreto, err := nuevoSecretoTOTP()
	if err != nil {
		return "", "", err
	}
	secretoCifrado, err := s.cifrador.Cifrar(secreto, contextoTOTP(u.ID))
	if err != nil {
		return "", "", err
	}
	filas, err := s.q.GuardarSecretoTOTP(ctx, db.GuardarSecretoTOTPParams{ID: u.ID, SecretoCifrado: secretoCifrado})
	if err != nil {
		return "", "", err
	}
	if filas == 0 {
		return "", "", Err2FAYaActivo
	}

	return base32SinRelleno.EncodeToString(secreto), urlTOTP(secreto, etiquetaCuenta(u)), nil
}

// ActivarTOTP confirma que la app quedó bien configurada y enciende el 2FA.
// Cierra las demás sesiones, que se abrieron sin segundo factor.
func (s *Service) ActivarTOTP(ctx context.Context, actual Sesion, codigo string, m Meta) error {
	t, err := s.q.ObtenerTOTP(ctx, actual.UsuarioID)
	if err != nil {
		return err
	}
	if t.TotpActivadoEn.Valid {
		return Err2FAYaActivo
	}
	if t.TotpSecretoCifrado == nil {
		return Err2FANoConfigurado
	}

	secreto, err := s.cifrador.Descifrar(t.TotpSecretoCifrado, contextoTOTP(actual.UsuarioID))
	if err != nil {
		return err
	}
	paso, ok := verificarTOTP(secreto, codigo, s.ahora())
	if !ok {
		return ErrCodigoInvalido
	}

	filas, err := s.q.ActivarTOTP(ctx, db.ActivarTOTPParams{ID: actual.UsuarioID, Paso: pgInt8(&paso)})
	if err != nil {
		return err
	}
	if filas == 0 {
		return Err2FAYaActivo
	}

	s.audit.Registrar(ctx, auditoria.Evento{
		UsuarioID: &actual.UsuarioID, ProveedorID: actual.ProveedorID, Accion: auditoria.TOTPActivado,
		Entidad: "usuario", EntidadID: &actual.UsuarioID, IP: m.IP, UserAgent: m.UserAgent,
	})
	_, err = s.CerrarOtrasSesiones(ctx, actual, m)
	return err
}

// DesactivarTOTP lo apaga el propio usuario: pide contraseña y código. Como
// en el login, cada contraseña o código errado cuenta para el bloqueo de la
// cuenta: con una sesión robada no se puede adivinar la contraseña aquí.
func (s *Service) DesactivarTOTP(ctx context.Context, actual Sesion, password, codigo string, m Meta) error {
	clave := claveUsuario(actual.UsuarioID)
	if err := s.verificarBloqueo(ctx, clave, m.IP); err != nil {
		return err
	}
	u, err := s.q.ObtenerUsuario(ctx, actual.UsuarioID)
	if err != nil {
		return err
	}
	if !u.TotpActivadoEn.Valid {
		return Err2FANoActivo
	}
	ok, err := VerificarPassword(password, u.PasswordHash)
	if err != nil {
		return err
	}
	if !ok {
		s.registrarFallo(ctx, clave, m)
		return ErrCredencialesInvalidas
	}
	if err := s.comprobarCodigo(ctx, u.ID, codigo); err != nil {
		if errors.Is(err, ErrCodigoInvalido) {
			s.registrarFallo(ctx, clave, m)
		}
		return err
	}
	if err := s.q.DesactivarTOTP(ctx, u.ID); err != nil {
		return err
	}
	s.audit.Registrar(ctx, auditoria.Evento{
		UsuarioID: &u.ID, ProveedorID: actual.ProveedorID, Accion: auditoria.TOTPDesactivado,
		Entidad: "usuario", EntidadID: &u.ID, IP: m.IP, UserAgent: m.UserAgent,
	})
	return nil
}

// DesactivarTOTPDeUsuario es el camino cuando alguien pierde el celular: el
// superadmin le apaga el 2FA y le cierra todas las sesiones.
func (s *Service) DesactivarTOTPDeUsuario(ctx context.Context, admin Sesion, usuarioID int64, m Meta) error {
	if _, err := s.q.ObtenerUsuario(ctx, usuarioID); errors.Is(err, pgx.ErrNoRows) {
		return ErrNoEncontrado
	} else if err != nil {
		return err
	}
	if err := s.q.DesactivarTOTP(ctx, usuarioID); err != nil {
		return err
	}
	s.audit.Registrar(ctx, auditoria.Evento{
		UsuarioID: &admin.UsuarioID, Accion: auditoria.TOTPDesactivado,
		Entidad: "usuario", EntidadID: &usuarioID, IP: m.IP, UserAgent: m.UserAgent,
		Datos: map[string]any{"por_administrador": true},
	})
	_, err := s.RevocarSesionesDeUsuario(ctx, admin, usuarioID, m)
	return err
}

// comprobarCodigo valida el código y lo marca como usado (no se puede repetir).
func (s *Service) comprobarCodigo(ctx context.Context, usuarioID int64, codigo string) error {
	t, err := s.q.ObtenerTOTP(ctx, usuarioID)
	if err != nil {
		return err
	}
	if !t.TotpActivadoEn.Valid || t.TotpSecretoCifrado == nil {
		return Err2FANoActivo
	}
	secreto, err := s.cifrador.Descifrar(t.TotpSecretoCifrado, contextoTOTP(usuarioID))
	if err != nil {
		return err
	}
	paso, ok := verificarTOTP(secreto, codigo, s.ahora())
	if !ok {
		return ErrCodigoInvalido
	}
	filas, err := s.q.AvanzarPasoTOTP(ctx, db.AvanzarPasoTOTPParams{ID: usuarioID, Paso: pgInt8(&paso)})
	if err != nil {
		return err
	}
	if filas == 0 {
		return ErrCodigoInvalido // ese código ya se usó
	}
	return nil
}

// ---------------------------------------------------------------------------
// Cambio de contraseña
// ---------------------------------------------------------------------------

type CambioPassword struct {
	Actual string
	Nueva  string
	Codigo string // obligatorio si el usuario tiene 2FA activo
}

// CambiarPassword exige la contraseña actual (y el código 2FA si está activo),
// para que alguien que encuentre una sesión abierta no pueda quedarse con la
// cuenta. Una contraseña actual errada cuenta como intento fallido de login.
// Al terminar cierra todas las demás sesiones: si la contraseña estaba
// comprometida, el intruso queda afuera.
func (s *Service) CambiarPassword(ctx context.Context, actual Sesion, in CambioPassword, m Meta) error {
	clave := claveUsuario(actual.UsuarioID)
	if err := s.verificarBloqueo(ctx, clave, m.IP); err != nil {
		return err
	}

	u, err := s.q.ObtenerUsuario(ctx, actual.UsuarioID)
	if err != nil {
		return err
	}

	ok, err := VerificarPassword(in.Actual, u.PasswordHash)
	if err != nil {
		return err
	}
	if !ok {
		s.registrarFallo(ctx, clave, m)
		s.audit.Registrar(ctx, auditoria.Evento{
			UsuarioID: &u.ID, ProveedorID: actual.ProveedorID, Accion: auditoria.PasswordFallido,
			Entidad: "usuario", EntidadID: &u.ID, IP: m.IP, UserAgent: m.UserAgent,
		})
		return ErrPasswordActual
	}

	if u.TotpActivadoEn.Valid {
		if in.Codigo == "" {
			return ErrCodigoRequerido
		}
		if err := s.comprobarCodigo(ctx, u.ID, in.Codigo); err != nil {
			if errors.Is(err, ErrCodigoInvalido) {
				s.registrarFallo(ctx, clave, m)
			}
			return err
		}
	}

	if err := ValidarPassword(in.Nueva); err != nil {
		return err
	}
	if in.Nueva == in.Actual {
		return ErrPasswordIgual
	}

	hash, err := HashPassword(in.Nueva)
	if err != nil {
		return err
	}
	if _, err := s.q.CambiarPassword(ctx, db.CambiarPasswordParams{ID: u.ID, PasswordHash: hash}); err != nil {
		return err
	}

	s.registrarExito(ctx, clave, m)
	s.audit.Registrar(ctx, auditoria.Evento{
		UsuarioID: &u.ID, ProveedorID: actual.ProveedorID, Accion: auditoria.PasswordCambiado,
		Entidad: "usuario", EntidadID: &u.ID, IP: m.IP, UserAgent: m.UserAgent,
	})
	_, err = s.CerrarOtrasSesiones(ctx, actual, m)
	return err
}

// ---------------------------------------------------------------------------
// Usuarios
// ---------------------------------------------------------------------------

type NuevoUsuario struct {
	Nombre      string
	Email       string
	Telefono    string
	Password    string
	Rol         db.RolUsuario
	ProveedorID *int64
	ClienteID   *int64
}

// CrearUsuario crea un usuario fuera de una transacción. Quién puede crear qué
// lo decide el módulo usuarios antes de llamar aquí.
func (s *Service) CrearUsuario(ctx context.Context, in NuevoUsuario, creadoPor *int64, m Meta) (int64, error) {
	return s.CrearUsuarioCon(ctx, s.q, in, creadoPor, m)
}

// CrearUsuarioCon normaliza el contacto, valida y guarda la contraseña con
// Argon2id usando q, que puede ser una transacción en curso.
func (s *Service) CrearUsuarioCon(ctx context.Context, q *db.Queries, in NuevoUsuario, creadoPor *int64, m Meta) (int64, error) {
	nombre, err := validacion.Texto("nombre", in.Nombre, maxNombre, true)
	if err != nil {
		return 0, err
	}
	if !in.Rol.Valid() {
		return 0, validacion.Nuevo("rol", "Rol inválido")
	}
	if err := ValidarPassword(in.Password); err != nil {
		return 0, validacion.Nuevo("password", err.Error())
	}
	email, tel, err := s.NormalizarContacto(in.Email, in.Telefono)
	if err != nil {
		return 0, err
	}

	hash, err := HashPassword(in.Password)
	if err != nil {
		return 0, err
	}
	id, err := q.CrearUsuario(ctx, db.CrearUsuarioParams{
		Nombre:       nombre,
		Email:        texto(email),
		Telefono:     texto(tel),
		PasswordHash: hash,
		Rol:          in.Rol,
		ProveedorID:  pgInt8(in.ProveedorID),
		ClienteID:    pgInt8(in.ClienteID),
	})
	if err != nil {
		return 0, ErrorDeGuardado(err)
	}
	s.audit.RegistrarCon(ctx, q, auditoria.Evento{
		UsuarioID: creadoPor, ProveedorID: in.ProveedorID, Accion: auditoria.UsuarioCreado,
		Entidad: "usuario", EntidadID: &id, IP: m.IP, UserAgent: m.UserAgent,
		Datos: map[string]any{"rol": in.Rol},
	})
	return id, nil
}

// NormalizarContacto deja el email en minúsculas y el celular en E.164. Al
// menos uno de los dos es obligatorio: es con lo que la persona inicia sesión.
func (s *Service) NormalizarContacto(email, celular string) (string, string, error) {
	email, err := validacion.Texto("email", email, maxEmail, false)
	if err != nil {
		return "", "", err
	}
	email = strings.ToLower(email)
	if email != "" && (!strings.Contains(email, "@") || strings.ContainsAny(email, " \t\n")) {
		return "", "", validacion.Nuevo("email", "Email inválido")
	}
	if celular, err = validacion.Texto("telefono", celular, maxTelefono, false); err != nil {
		return "", "", err
	}
	var tel string
	if celular != "" {
		var err error
		if tel, err = s.tel.Normalizar(celular); err != nil {
			return "", "", validacion.Nuevo("telefono", "Número de celular inválido")
		}
	}
	if email == "" && tel == "" {
		return "", "", validacion.Nuevo("email", "Se necesita un email o un celular para iniciar sesión")
	}
	return email, tel, nil
}

// ErrorDeGuardado traduce los errores de restricciones de la base de datos a
// errores de validación que el formulario puede mostrar.
// NormalizarTelefono lleva un teléfono a E.164 (+573001234567) con el país por
// defecto de la configuración. Lo usan los módulos que guardan teléfonos.
func (s *Service) NormalizarTelefono(t string) (string, error) {
	return s.tel.Normalizar(t)
}

func ErrorDeGuardado(err error) error {
	if r, ok := database.ViolacionUnica(err); ok {
		switch r {
		case "usuarios_email_key":
			return validacion.Nuevo("email", "Ya existe una cuenta con ese email")
		case "usuarios_telefono_key":
			return validacion.Nuevo("telefono", "Ya existe una cuenta con ese celular")
		case "clientes_documento_key":
			return validacion.Nuevo("nit", "Ya hay una ferretería registrada con ese documento")
		case "proveedores_nit_key":
			return validacion.Nuevo("nit", "Ya hay una distribuidora registrada con ese NIT")
		}
	}
	if r, ok := database.ViolacionForanea(err); ok {
		switch {
		case strings.Contains(r, "proveedor"):
			return validacion.Nuevo("proveedor_id", "La distribuidora no existe")
		case strings.Contains(r, "cliente"):
			return validacion.Nuevo("cliente_id", "El cliente no existe")
		}
	}
	if r, ok := database.ViolacionCheck(err); ok && r == "usuarios_pertenencia" {
		return validacion.Nuevo("rol", "El rol no corresponde a la distribuidora o cliente indicado")
	}
	return err
}

// ---------------------------------------------------------------------------
// Registro de ferreterías (tienda)
// ---------------------------------------------------------------------------

type RegistroCliente struct {
	RazonSocial     string
	NIT             string
	Ciudad          string
	Direccion       string
	TelefonoNegocio string // si viene vacío se usa el celular de la persona
	Nombre          string
	Email           string
	Celular         string
	Password        string
	AceptaDatos     bool // Ley 1581: autorización de tratamiento de datos
}

// RegistrarCliente crea la ferretería y su usuario en una sola transacción, la
// deja activa de inmediato e inicia la sesión en la tienda.
func (s *Service) RegistrarCliente(ctx context.Context, in RegistroCliente, m Meta) (ResultadoLogin, error) {
	if err := s.limiteRegistros(ctx, m, auditoria.ClienteRegistrado); err != nil {
		return ResultadoLogin{}, err
	}
	if !in.AceptaDatos {
		return ResultadoLogin{}, validacion.Nuevo("acepta_datos", "Debes autorizar el tratamiento de tus datos para registrarte")
	}

	var err error
	campos := []struct {
		nombre      string
		valor       *string
		maximo      int
		obligatorio bool
	}{
		{"razon_social", &in.RazonSocial, maxRazonSocial, true},
		{"nit", &in.NIT, maxNIT, false},
		{"ciudad", &in.Ciudad, maxCiudad, true},
		{"direccion", &in.Direccion, maxDireccion, true},
		{"telefono_negocio", &in.TelefonoNegocio, maxTelefono, false},
	}
	for _, c := range campos {
		if *c.valor, err = validacion.Texto(c.nombre, *c.valor, c.maximo, c.obligatorio); err != nil {
			return ResultadoLogin{}, err
		}
	}

	telNegocio := in.TelefonoNegocio
	if telNegocio == "" {
		telNegocio = in.Celular
	}
	telNegocio, err = s.tel.Normalizar(telNegocio)
	if err != nil {
		return ResultadoLogin{}, validacion.Nuevo("telefono_negocio", "Número de teléfono del negocio inválido")
	}
	email, err := validacion.Texto("email", in.Email, maxEmail, false)
	if err != nil {
		return ResultadoLogin{}, err
	}

	var usuarioID int64
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		clienteID, err := q.CrearCliente(ctx, db.CrearClienteParams{
			RazonSocial:   in.RazonSocial,
			Nit:           texto(in.NIT),
			Ciudad:        in.Ciudad,
			Direccion:     in.Direccion,
			Telefono:      telNegocio,
			Email:         texto(strings.ToLower(email)),
			AceptaDatosEn: ts(s.ahora()),
		})
		if err != nil {
			return ErrorDeGuardado(err)
		}
		usuarioID, err = s.CrearUsuarioCon(ctx, q, NuevoUsuario{
			Nombre: in.Nombre, Email: in.Email, Telefono: in.Celular, Password: in.Password,
			Rol: db.RolUsuarioCliente, ClienteID: &clienteID,
		}, nil, m)
		if err != nil {
			return err
		}
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &usuarioID, Accion: auditoria.ClienteRegistrado,
			Entidad: "cliente", EntidadID: &clienteID, IP: m.IP, UserAgent: m.UserAgent,
		})
		return nil
	})
	if err != nil {
		return ResultadoLogin{}, err
	}

	u, err := s.q.ObtenerUsuario(ctx, usuarioID)
	if err != nil {
		return ResultadoLogin{}, err
	}
	return s.completarLogin(ctx, u, db.CanalSesionTienda, "", m, false)
}

// ---------------------------------------------------------------------------
// Ayudas
// ---------------------------------------------------------------------------

// buscarUsuario decide si lo escrito es email o celular y lo normaliza.
func (s *Service) buscarUsuario(ctx context.Context, entrada string) (identificador string, u db.ObtenerUsuarioRow, encontrado bool, err error) {
	entrada, err = validacion.Texto("identificador", entrada, maxIdentificador, true)
	if err != nil {
		// Vacío, demasiado largo o con caracteres de control: no existe.
		return "", u, false, nil
	}

	var fila db.ObtenerUsuarioRow
	if strings.Contains(entrada, "@") {
		identificador = strings.ToLower(entrada)
		r, e := s.q.BuscarUsuarioPorEmail(ctx, identificador)
		fila, err = db.ObtenerUsuarioRow(r), e
	} else {
		tel, e := s.tel.Normalizar(entrada)
		if e != nil {
			// No es un celular válido: no existe, pero el intento cuenta igual.
			return strings.ToLower(entrada), u, false, nil
		}
		identificador = tel
		r, e := s.q.BuscarUsuarioPorTelefono(ctx, pgtype.Text{String: tel, Valid: true})
		fila, err = db.ObtenerUsuarioRow(r), e
	}

	if errors.Is(err, pgx.ErrNoRows) {
		return identificador, u, false, nil
	}
	if err != nil {
		return identificador, u, false, err
	}
	return identificador, fila, true, nil
}

// ---------------------------------------------------------------------------
// Registro de proveedores (tienda → panel)
// ---------------------------------------------------------------------------

type RegistroProveedor struct {
	Nombre      string // nombre comercial de la distribuidora
	NIT         string
	Ciudad      string
	Direccion   string
	WhatsApp    string // si viene vacío se usa el celular de la persona
	Persona     string // quien administra la cuenta
	Email       string
	Celular     string
	Password    string
	AceptaDatos bool
}

// RegistrarProveedor crea la distribuidora y su primer usuario (rol proveedor)
// en una sola transacción. La distribuidora publica sin aprobación previa
// (estado verificado por defecto) y el superadmin la puede suspender.
//
// No inicia sesión: un proveedor entra por el dashboard, que es otro sitio,
// y la cookie de la tienda no le sirve allá.
func (s *Service) RegistrarProveedor(ctx context.Context, in RegistroProveedor, m Meta) (db.ObtenerUsuarioRow, error) {
	var vacio db.ObtenerUsuarioRow
	if err := s.limiteRegistros(ctx, m, auditoria.ProveedorRegistrado); err != nil {
		return vacio, err
	}
	if !in.AceptaDatos {
		return vacio, validacion.Nuevo("acepta_datos", "Debes autorizar el tratamiento de tus datos para registrarte")
	}

	var err error
	campos := []struct {
		nombre      string
		valor       *string
		maximo      int
		obligatorio bool
	}{
		{"nombre", &in.Nombre, maxRazonSocial, true},
		{"nit", &in.NIT, maxNIT, false},
		{"ciudad", &in.Ciudad, maxCiudad, true},
		{"direccion", &in.Direccion, maxDireccion, false},
		{"whatsapp", &in.WhatsApp, maxTelefono, false},
		// La persona se valida aquí con su propio campo: "nombre" es el de la distribuidora.
		{"persona", &in.Persona, maxNombre, true},
	}
	for _, c := range campos {
		if *c.valor, err = validacion.Texto(c.nombre, *c.valor, c.maximo, c.obligatorio); err != nil {
			return vacio, err
		}
	}

	whatsapp := in.WhatsApp
	if whatsapp == "" {
		whatsapp = in.Celular
	}
	if whatsapp != "" {
		if whatsapp, err = s.tel.Normalizar(whatsapp); err != nil {
			return vacio, validacion.Nuevo("whatsapp", "Número de WhatsApp inválido")
		}
	}
	email, err := validacion.Texto("email", in.Email, maxEmail, false)
	if err != nil {
		return vacio, err
	}

	slugLibre, err := s.slugProveedorLibre(ctx, in.Nombre)
	if err != nil {
		return vacio, err
	}

	var usuarioID int64
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		proveedorID, err := q.CrearProveedor(ctx, db.CrearProveedorParams{
			Nombre:    in.Nombre,
			Slug:      slugLibre,
			Nit:       texto(in.NIT),
			Ciudad:    in.Ciudad,
			Direccion: texto(in.Direccion),
			Whatsapp:  texto(whatsapp),
			Email:     texto(strings.ToLower(email)),
		})
		if err != nil {
			return ErrorDeGuardado(err)
		}
		// Toda cuenta nace con su sucursal principal, los perfiles de permisos y las categorías de egreso de partida.
		if _, err := q.CrearSucursalPrincipal(ctx, proveedorID); err != nil {
			return err
		}
		if err := q.CrearPerfilesPartida(ctx, proveedorID); err != nil {
			return err
		}
		if err := q.CrearCategoriasEgresoPartida(ctx, proveedorID); err != nil {
			return err
		}
		usuarioID, err = s.CrearUsuarioCon(ctx, q, NuevoUsuario{
			Nombre: in.Persona, Email: in.Email, Telefono: in.Celular, Password: in.Password,
			Rol: db.RolUsuarioProveedor, ProveedorID: &proveedorID,
		}, nil, m)
		if err != nil {
			return err
		}
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &usuarioID, ProveedorID: &proveedorID, Accion: auditoria.ProveedorRegistrado,
			Entidad: "proveedor", EntidadID: &proveedorID, IP: m.IP, UserAgent: m.UserAgent,
			Datos: map[string]any{"slug": slugLibre},
		})
		return nil
	})
	if err != nil {
		return vacio, err
	}
	return s.q.ObtenerUsuario(ctx, usuarioID)
}

// slugProveedorLibre arma el slug de la URL pública del proveedor y, si ya
// existe, le agrega un número (-2, -3...). La restricción UNIQUE de la base
// de datos sigue siendo la última barrera ante dos registros simultáneos.
func (s *Service) slugProveedorLibre(ctx context.Context, nombre string) (string, error) {
	base := slug.Desde(nombre)
	if base == "" {
		base = "distribuidora"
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
	return "", validacion.Nuevo("nombre", "Ya hay muchas distribuidoras con ese nombre. Agrégale la ciudad o un apellido")
}

// limiteRegistros frena la creación masiva de cuentas desde una misma IP. Se
// cuenta en la auditoría, así el límite sobrevive a reinicios de la API.
func (s *Service) limiteRegistros(ctx context.Context, m Meta, accion string) error {
	if m.IP == nil {
		return nil
	}
	recientes, err := s.q.AccionesRecientesPorIP(ctx, db.AccionesRecientesPorIPParams{
		Accion: accion, Ip: m.IP,
		Desde: ts(s.ahora().Add(-ventanaRegistros)), Limite: maxRegistrosIP,
	})
	if err != nil {
		return err
	}
	if len(recientes) >= maxRegistrosIP {
		return &BloqueadoError{
			Hasta:   recientes[0].Time.Add(ventanaRegistros),
			Mensaje: "Se crearon demasiadas cuentas desde esta conexión",
		}
	}
	return nil
}

func (s *Service) crearSesion(ctx context.Context, usuarioID int64, canal db.CanalSesion, pendiente bool, dur time.Duration, m Meta) (string, time.Time, error) {
	token, hash, err := nuevoToken()
	if err != nil {
		return "", time.Time{}, err
	}
	expira := s.ahora().Add(dur)
	_, err = s.q.CrearSesion(ctx, db.CrearSesionParams{
		UsuarioID:    usuarioID,
		TokenHash:    hash,
		Canal:        canal,
		Pendiente2fa: pendiente,
		Ip:           m.IP,
		UserAgent:    texto(m.UserAgent),
		ExpiraEn:     ts(expira),
	})
	if err != nil {
		return "", time.Time{}, err
	}
	return token, expira, nil
}

func (s *Service) verificarBloqueo(ctx context.Context, clave string, ip *netip.Addr) error {
	desde := ts(s.ahora().Add(-ventanaIntentos))

	fallos, err := s.q.FallosRecientesPorIdentificador(ctx, db.FallosRecientesPorIdentificadorParams{
		Identificador: clave, Desde: desde, Limite: maxFallosCuenta,
	})
	if err != nil {
		return err
	}
	if len(fallos) >= maxFallosCuenta {
		// Ventana móvil: se libera cuando el fallo más viejo sale de los 15 minutos.
		return &BloqueadoError{Hasta: fallos[len(fallos)-1].Time.Add(ventanaIntentos)}
	}

	if ip != nil {
		fallosIP, err := s.q.FallosRecientesPorIP(ctx, db.FallosRecientesPorIPParams{
			Ip: ip, Desde: desde, Limite: maxFallosIP,
		})
		if err != nil {
			return err
		}
		if len(fallosIP) >= maxFallosIP {
			return &BloqueadoError{Hasta: fallosIP[len(fallosIP)-1].Time.Add(ventanaIntentos)}
		}
	}
	return nil
}

func (s *Service) registrarFallo(ctx context.Context, clave string, m Meta) {
	_ = s.q.RegistrarIntentoLogin(ctx, db.RegistrarIntentoLoginParams{Identificador: clave, Ip: m.IP, Exitoso: false})
}

func (s *Service) registrarExito(ctx context.Context, clave string, m Meta) {
	_ = s.q.RegistrarIntentoLogin(ctx, db.RegistrarIntentoLoginParams{Identificador: clave, Ip: m.IP, Exitoso: true})
}

func claveIntentos(identificador string, u db.ObtenerUsuarioRow, encontrado bool) string {
	if encontrado {
		return claveUsuario(u.ID)
	}
	return identificador
}

func claveUsuario(id int64) string {
	return fmt.Sprintf("usuario:%d", id)
}

func contextoTOTP(usuarioID int64) []byte {
	return fmt.Appendf(nil, "totp:%d", usuarioID)
}

func etiquetaCuenta(u db.ObtenerUsuarioRow) string {
	if u.Email.Valid {
		return u.Email.String
	}
	if u.Telefono.Valid {
		return u.Telefono.String
	}
	return u.Nombre
}

func idSi(cond bool, id int64) *int64 {
	if !cond {
		return nil
	}
	return &id
}

func ts(t time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: t, Valid: true}
}

func texto(s string) pgtype.Text {
	return pgtype.Text{String: s, Valid: s != ""}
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
