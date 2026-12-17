package auth

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/httpx"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/limite"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

type Handler struct {
	svc     *Service
	cookies cookies
	logger  *slog.Logger
}

// NuevoHandler: cookieSegura debe ser true en producción (cookie solo por HTTPS).
func NuevoHandler(svc *Service, cookieSegura bool, logger *slog.Logger) *Handler {
	return &Handler{svc: svc, cookies: cookies{segura: cookieSegura}, logger: logger}
}

// Límite estricto y compartido por los endpoints que reciben contraseñas o
// códigos: 10 peticiones por minuto por IP entre todos ellos. Se suma al
// bloqueo por cuenta (5 fallos en 15 min) y al de registros (5 por hora).
const (
	limiteSensible        = 10
	ventanaLimiteSensible = time.Minute
)

func (h *Handler) Routes(r chi.Router) {
	sensible := limite.PorIP(limiteSensible, ventanaLimiteSensible)

	r.With(sensible).Post("/login", h.login)
	r.With(sensible).Post("/2fa", h.verificar2FA)
	r.With(sensible).Post("/registro", h.registro)
	r.With(sensible).Post("/registro-proveedor", h.registroProveedor)
	// Invitaciones: los intentos con enlaces inválidos cuentan en el mismo límite.
	r.With(sensible).Get("/invitacion/{token}", h.verInvitacion)
	r.With(sensible).Post("/registro-invitacion", h.registroInvitacion)

	// Lo único que puede hacer quien debe cambiar la contraseña.
	r.Group(func(r chi.Router) {
		r.Use(h.RequerirSesion)

		r.Get("/me", h.me)
		r.With(sensible).Post("/password", h.cambiarPassword)
		r.Post("/logout", h.logout)
	})

	r.Group(func(r chi.Router) {
		r.Use(h.Requerir)

		r.Get("/sesiones", h.listarSesiones)
		r.Delete("/sesiones/{id}", h.revocarSesion)
		r.Post("/sesiones/cerrar-otras", h.cerrarOtras)

		r.Post("/2fa/configurar", h.configurar2FA)
		r.Post("/2fa/activar", h.activar2FA)
		r.Post("/2fa/desactivar", h.desactivar2FA)
	})
}

// ---------------------------------------------------------------------------
// Middlewares
// ---------------------------------------------------------------------------

// Autenticar lee la cookie y, si la tarjeta es válida, deja la sesión en el
// contexto. Si no hay cookie o no sirve, la petición sigue como anónima: cada
// ruta decide si exige sesión con Requerir.
func (h *Handler) Autenticar(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie(NombreCookie)
		if err != nil || c.Value == "" {
			next.ServeHTTP(w, r)
			return
		}

		sesion, pendiente, err := h.svc.ValidarToken(r.Context(), c.Value)
		switch {
		case errors.Is(err, ErrSesionInvalida):
			h.cookies.borrar(w)
			next.ServeHTTP(w, r)
		case err != nil:
			h.errorInterno(w, r, err)
		case pendiente:
			// Pre-tarjeta del 2FA: no autentica nada más que /auth/2fa.
			next.ServeHTTP(w, r)
		default:
			next.ServeHTTP(w, r.WithContext(conSesion(r.Context(), sesion)))
		}
	})
}

// RequerirSesion exige una sesión, aunque tenga pendiente el cambio de
// contraseña. Solo para /auth/me, /auth/password y /auth/logout.
func (h *Handler) RequerirSesion(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, ok := SesionDe(r.Context()); !ok {
			httpx.WriteError(w, http.StatusUnauthorized, "no_autenticado", "Inicia sesión para continuar")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// Requerir exige una sesión completa: con la contraseña al día.
// Es el que deben usar todos los módulos.
func (h *Handler) Requerir(next http.Handler) http.Handler {
	return h.RequerirSesion(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if s, _ := SesionDe(r.Context()); s.DebeCambiarPassword {
			httpx.WriteError(w, http.StatusForbidden, "debe_cambiar_password",
				"Un administrador reseteó tu contraseña. Cámbiala para continuar")
			return
		}
		next.ServeHTTP(w, r)
	}))
}

// RequerirPermiso exige una sesión completa con el permiso indicado.
func (h *Handler) RequerirPermiso(p Permiso) func(http.Handler) http.Handler {
	return h.RequerirAlgunPermiso(p)
}

// RequerirAlgunPermiso deja pasar si la sesión tiene al menos uno de los permisos.
func (h *Handler) RequerirAlgunPermiso(ps ...Permiso) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return h.Requerir(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			s, _ := SesionDe(r.Context())
			for _, p := range ps {
				if s.Puede(p) {
					next.ServeHTTP(w, r)
					return
				}
			}
			httpx.WriteError(w, http.StatusForbidden, "sin_permiso", "No tienes permiso para esta acción")
		}))
	}
}

// ---------------------------------------------------------------------------
// Login y 2FA
// ---------------------------------------------------------------------------

type loginRequest struct {
	Identificador string         `json:"identificador"`
	Password      string         `json:"password"`
	Canal         db.CanalSesion `json:"canal"`
}

type loginResponse struct {
	Requiere2FA bool             `json:"requiere_2fa"`
	Usuario     *usuarioResponse `json:"usuario"`
}

func (h *Handler) login(w http.ResponseWriter, r *http.Request) {
	var req loginRequest
	if !h.decode(w, r, &req) {
		return
	}

	res, err := h.svc.Login(r.Context(), LoginInput{
		Identificador: req.Identificador, Password: req.Password, Canal: req.Canal,
	}, meta(r))
	if err != nil {
		h.responderError(w, r, err)
		return
	}

	h.cookies.poner(w, res.Token, res.Expira)
	if res.Requiere2FA {
		httpx.WriteJSON(w, http.StatusOK, loginResponse{Requiere2FA: true})
		return
	}
	u := nuevoUsuarioResponse(res.Usuario)
	httpx.WriteJSON(w, http.StatusOK, loginResponse{Usuario: &u})
}

type codigoRequest struct {
	Codigo string `json:"codigo"`
}

func (h *Handler) verificar2FA(w http.ResponseWriter, r *http.Request) {
	c, err := r.Cookie(NombreCookie)
	if err != nil || c.Value == "" {
		h.responderError(w, r, ErrSesionInvalida)
		return
	}
	var req codigoRequest
	if !h.decode(w, r, &req) {
		return
	}

	res, err := h.svc.Verificar2FA(r.Context(), c.Value, req.Codigo, meta(r))
	if err != nil {
		h.responderError(w, r, err)
		return
	}

	h.cookies.poner(w, res.Token, res.Expira)
	u := nuevoUsuarioResponse(res.Usuario)
	httpx.WriteJSON(w, http.StatusOK, loginResponse{Usuario: &u})
}

type registroRequest struct {
	RazonSocial     string `json:"razon_social"`
	NIT             string `json:"nit"`
	Ciudad          string `json:"ciudad"`
	Direccion       string `json:"direccion"`
	TelefonoNegocio string `json:"telefono_negocio"`
	Nombre          string `json:"nombre"`
	Email           string `json:"email"`
	Celular         string `json:"celular"`
	Password        string `json:"password"`
	AceptaDatos     bool   `json:"acepta_datos"`
}

// registro crea la ferretería desde la tienda y deja la sesión iniciada.
func (h *Handler) registro(w http.ResponseWriter, r *http.Request) {
	var req registroRequest
	if !h.decode(w, r, &req) {
		return
	}
	res, err := h.svc.RegistrarCliente(r.Context(), RegistroCliente(req), meta(r))
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	h.cookies.poner(w, res.Token, res.Expira)
	u := nuevoUsuarioResponse(res.Usuario)
	httpx.WriteJSON(w, http.StatusCreated, loginResponse{Usuario: &u})
}

func (h *Handler) verInvitacion(w http.ResponseWriter, r *http.Request) {
	inv, err := h.svc.VerInvitacion(r.Context(), chi.URLParam(r, "token"))
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, inv)
}

type registroInvitacionRequest struct {
	Token       string `json:"token"`
	Nombre      string `json:"nombre"`
	Email       string `json:"email"`
	Celular     string `json:"celular"`
	Password    string `json:"password"`
	AceptaDatos bool   `json:"acepta_datos"`
}

// registroInvitacion crea la cuenta de una ferretería ya registrada (con su
// enlace de invitación) y deja la sesión iniciada.
func (h *Handler) registroInvitacion(w http.ResponseWriter, r *http.Request) {
	var req registroInvitacionRequest
	if !h.decode(w, r, &req) {
		return
	}
	res, err := h.svc.RegistrarConInvitacion(r.Context(), RegistroInvitacion(req), meta(r))
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	h.cookies.poner(w, res.Token, res.Expira)
	u := nuevoUsuarioResponse(res.Usuario)
	httpx.WriteJSON(w, http.StatusCreated, loginResponse{Usuario: &u})
}

type registroProveedorRequest struct {
	Nombre      string `json:"nombre"`
	NIT         string `json:"nit"`
	Ciudad      string `json:"ciudad"`
	Direccion   string `json:"direccion"`
	WhatsApp    string `json:"whatsapp"`
	Persona     string `json:"persona"`
	Email       string `json:"email"`
	Celular     string `json:"celular"`
	Password    string `json:"password"`
	AceptaDatos bool   `json:"acepta_datos"`
}

type registroProveedorResponse struct {
	Usuario usuarioResponse `json:"usuario"`
}

// registroProveedor crea la distribuidora. No deja sesión: el proveedor
// ingresa después por el dashboard.
func (h *Handler) registroProveedor(w http.ResponseWriter, r *http.Request) {
	var req registroProveedorRequest
	if !h.decode(w, r, &req) {
		return
	}
	u, err := h.svc.RegistrarProveedor(r.Context(), RegistroProveedor(req), meta(r))
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, registroProveedorResponse{Usuario: nuevoUsuarioResponse(u)})
}

func (h *Handler) logout(w http.ResponseWriter, r *http.Request) {
	s, _ := SesionDe(r.Context())
	if err := h.svc.Logout(r.Context(), s, meta(r)); err != nil && !errors.Is(err, ErrNoEncontrado) {
		h.responderError(w, r, err)
		return
	}
	h.cookies.borrar(w)
	w.WriteHeader(http.StatusNoContent)
}

// ---------------------------------------------------------------------------
// Usuario actual
// ---------------------------------------------------------------------------

type usuarioResponse struct {
	ID                  int64         `json:"id"`
	Nombre              string        `json:"nombre"`
	Email               *string       `json:"email"`
	Telefono            *string       `json:"telefono"`
	Rol                 db.RolUsuario `json:"rol"`
	ProveedorID         *int64        `json:"proveedor_id"`
	ClienteID           *int64        `json:"cliente_id"`
	DosPasos            bool          `json:"dos_pasos"`
	DebeCambiarPassword bool          `json:"debe_cambiar_password"`
	Permisos            []Permiso     `json:"permisos"`
	// Sucursales a las que tiene acceso. Vacío = todas las de su cuenta.
	Sucursales []int64 `json:"sucursales"`
}

func nuevoUsuarioResponse(u db.ObtenerUsuarioRow) usuarioResponse {
	return usuarioResponse{
		ID:                  u.ID,
		Nombre:              u.Nombre,
		Email:               textoPtr(u.Email.String, u.Email.Valid),
		Telefono:            textoPtr(u.Telefono.String, u.Telefono.Valid),
		Rol:                 u.Rol,
		ProveedorID:         ptrInt8(u.ProveedorID),
		ClienteID:           ptrInt8(u.ClienteID),
		DosPasos:            u.TotpActivadoEn.Valid,
		DebeCambiarPassword: u.DebeCambiarPassword,
		Permisos:            PermisosDe(u.Rol),
		Sucursales:          []int64{},
	}
}

func (h *Handler) me(w http.ResponseWriter, r *http.Request) {
	s, _ := SesionDe(r.Context())
	u, err := h.svc.q.ObtenerUsuario(r.Context(), s.UsuarioID)
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	res := nuevoUsuarioResponse(u)
	// Permisos y sucursales efectivos: con perfil, los del perfil.
	res.Permisos = s.Permisos()
	if len(s.Sucursales) > 0 {
		res.Sucursales = s.Sucursales
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

type cambiarPasswordRequest struct {
	PasswordActual string `json:"password_actual"`
	PasswordNueva  string `json:"password_nueva"`
	Codigo         string `json:"codigo"`
}

func (h *Handler) cambiarPassword(w http.ResponseWriter, r *http.Request) {
	var req cambiarPasswordRequest
	if !h.decode(w, r, &req) {
		return
	}
	s, _ := SesionDe(r.Context())
	err := h.svc.CambiarPassword(r.Context(), s, CambioPassword{
		Actual: req.PasswordActual, Nueva: req.PasswordNueva, Codigo: req.Codigo,
	}, meta(r))
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---------------------------------------------------------------------------
// Sesiones activas
// ---------------------------------------------------------------------------

type sesionResponse struct {
	ID          int64          `json:"id"`
	Canal       db.CanalSesion `json:"canal"`
	IP          *string        `json:"ip"`
	UserAgent   string         `json:"user_agent"`
	CreadaEn    time.Time      `json:"creada_en"`
	UltimoUsoEn time.Time      `json:"ultimo_uso_en"`
	ExpiraEn    time.Time      `json:"expira_en"`
	Actual      bool           `json:"actual"`
}

func (h *Handler) listarSesiones(w http.ResponseWriter, r *http.Request) {
	s, _ := SesionDe(r.Context())
	sesiones, err := h.svc.ListarSesiones(r.Context(), s)
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	res := make([]sesionResponse, len(sesiones))
	for i, x := range sesiones {
		var ip *string
		if x.IP != nil {
			ip = textoPtr(x.IP.String(), true)
		}
		res[i] = sesionResponse{
			ID: x.ID, Canal: x.Canal, IP: ip, UserAgent: x.UserAgent,
			CreadaEn: x.CreadaEn, UltimoUsoEn: x.UltimoUso, ExpiraEn: x.ExpiraEn, Actual: x.Actual,
		}
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) revocarSesion(w http.ResponseWriter, r *http.Request) {
	id, ok := h.idDeRuta(w, r)
	if !ok {
		return
	}
	s, _ := SesionDe(r.Context())
	if err := h.svc.RevocarSesion(r.Context(), s, id, meta(r)); err != nil {
		h.responderError(w, r, err)
		return
	}
	if id == s.ID {
		h.cookies.borrar(w)
	}
	w.WriteHeader(http.StatusNoContent)
}

type cantidadResponse struct {
	Cerradas int64 `json:"cerradas"`
}

func (h *Handler) cerrarOtras(w http.ResponseWriter, r *http.Request) {
	s, _ := SesionDe(r.Context())
	n, err := h.svc.CerrarOtrasSesiones(r.Context(), s, meta(r))
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, cantidadResponse{Cerradas: n})
}

// ---------------------------------------------------------------------------
// 2FA
// ---------------------------------------------------------------------------

type configurar2FAResponse struct {
	Secreto    string `json:"secreto"`
	OtpauthURL string `json:"otpauth_url"`
}

func (h *Handler) configurar2FA(w http.ResponseWriter, r *http.Request) {
	s, _ := SesionDe(r.Context())
	secreto, url, err := h.svc.ConfigurarTOTP(r.Context(), s)
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	// El secreto solo se muestra aquí, una vez. Que no lo guarde ningún caché.
	w.Header().Set("Cache-Control", "no-store")
	httpx.WriteJSON(w, http.StatusOK, configurar2FAResponse{Secreto: secreto, OtpauthURL: url})
}

func (h *Handler) activar2FA(w http.ResponseWriter, r *http.Request) {
	var req codigoRequest
	if !h.decode(w, r, &req) {
		return
	}
	s, _ := SesionDe(r.Context())
	if err := h.svc.ActivarTOTP(r.Context(), s, req.Codigo, meta(r)); err != nil {
		h.responderError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type desactivar2FARequest struct {
	Password string `json:"password"`
	Codigo   string `json:"codigo"`
}

func (h *Handler) desactivar2FA(w http.ResponseWriter, r *http.Request) {
	var req desactivar2FARequest
	if !h.decode(w, r, &req) {
		return
	}
	s, _ := SesionDe(r.Context())
	if err := h.svc.DesactivarTOTP(r.Context(), s, req.Password, req.Codigo, meta(r)); err != nil {
		h.responderError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---------------------------------------------------------------------------
// Ayudas
// ---------------------------------------------------------------------------

// ResponderError traduce los errores de auth (y los de validación) a HTTP.
// Otros módulos lo usan para no repetir el mapeo de errores comunes.
func (h *Handler) ResponderError(w http.ResponseWriter, r *http.Request, err error) {
	h.responderError(w, r, err)
}

func (h *Handler) responderError(w http.ResponseWriter, r *http.Request, err error) {
	if v, ok := validacion.Como(err); ok {
		httpx.WriteValidacion(w, v.Campo, v.Mensaje)
		return
	}
	var bloqueado *BloqueadoError
	switch {
	case errors.As(err, &bloqueado):
		espera := time.Until(bloqueado.Hasta)
		w.Header().Set("Retry-After", strconv.Itoa(int(math.Ceil(espera.Seconds()))))
		minutos := int(math.Ceil(espera.Minutes()))
		motivo := "Demasiados intentos fallidos"
		if bloqueado.Mensaje != "" {
			motivo = bloqueado.Mensaje
		}
		httpx.WriteError(w, http.StatusTooManyRequests, "demasiados_intentos",
			fmt.Sprintf("%s. Intenta de nuevo en %d minuto(s).", motivo, minutos))
	case errors.Is(err, ErrCredencialesInvalidas):
		httpx.WriteError(w, http.StatusUnauthorized, "credenciales_invalidas", "Usuario o contraseña incorrectos")
	case errors.Is(err, ErrPasswordActual):
		httpx.WriteError(w, http.StatusUnauthorized, "password_actual_incorrecta", "La contraseña actual no es correcta")
	case errors.Is(err, ErrInvitacionInvalida):
		httpx.WriteError(w, http.StatusNotFound, "invitacion_invalida",
			"Este enlace ya no sirve: se usó, venció o tu proveedor generó uno nuevo. Pídele que te envíe otro.")
	case errors.Is(err, ErrCodigoRequerido):
		httpx.WriteError(w, http.StatusBadRequest, "codigo_requerido", "Ingresa el código de tu app de verificación")
	case errors.Is(err, ErrPasswordCorto), errors.Is(err, ErrPasswordLargo), errors.Is(err, ErrPasswordIgual):
		httpx.WriteError(w, http.StatusUnprocessableEntity, "password_invalida", err.Error())
	case errors.Is(err, ErrCodigoInvalido):
		httpx.WriteError(w, http.StatusUnauthorized, "codigo_invalido", "El código no es válido o ya se usó")
	case errors.Is(err, ErrSesionInvalida):
		h.cookies.borrar(w)
		httpx.WriteError(w, http.StatusUnauthorized, "sesion_invalida", "La sesión venció. Inicia sesión de nuevo")
	case errors.Is(err, ErrCuentaInactiva):
		httpx.WriteError(w, http.StatusForbidden, "cuenta_inactiva", "Esta cuenta está desactivada")
	case errors.Is(err, ErrCanalNoPermitido):
		httpx.WriteError(w, http.StatusForbidden, "canal_no_permitido", "Esta cuenta no puede ingresar aquí")
	case errors.Is(err, Err2FAYaActivo):
		httpx.WriteError(w, http.StatusConflict, "2fa_ya_activo", err.Error())
	case errors.Is(err, Err2FANoConfigurado):
		httpx.WriteError(w, http.StatusConflict, "2fa_no_configurado", err.Error())
	case errors.Is(err, Err2FANoActivo):
		httpx.WriteError(w, http.StatusConflict, "2fa_no_activo", err.Error())
	case errors.Is(err, ErrNoEncontrado):
		httpx.WriteError(w, http.StatusNotFound, "no_encontrado", "No encontrado")
	case errors.Is(err, context.Canceled):
		// El cliente se fue: no hay a quién responder.
	default:
		h.errorInterno(w, r, err)
	}
}

func (h *Handler) errorInterno(w http.ResponseWriter, r *http.Request, err error) {
	h.logger.Error("auth: error interno", "path", r.URL.Path, "error", err)
	httpx.WriteError(w, http.StatusInternalServerError, "error_interno", "Ocurrió un error. Intenta de nuevo")
}

func (h *Handler) decode(w http.ResponseWriter, r *http.Request, dst any) bool {
	if err := httpx.DecodeJSON(w, r, dst); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return false
	}
	return true
}

func (h *Handler) idDeRuta(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "id inválido")
		return 0, false
	}
	return id, true
}

// MetaDe extrae IP y navegador de la petición para la auditoría.
func MetaDe(r *http.Request) Meta {
	return meta(r)
}

func meta(r *http.Request) Meta {
	ua := r.UserAgent()
	if len(ua) > 512 {
		ua = ua[:512]
	}
	return Meta{IP: httpx.IP(r), UserAgent: ua}
}

func textoPtr(s string, valido bool) *string {
	if !valido {
		return nil
	}
	return &s
}
