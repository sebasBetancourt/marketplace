package usuarios

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/httpx"
)

const (
	porPaginaDefecto = 50
	porPaginaMaximo  = 200
)

type Handler struct {
	svc  *Service
	auth *auth.Handler
}

func NuevoHandler(svc *Service, authHandler *auth.Handler) *Handler {
	return &Handler{svc: svc, auth: authHandler}
}

// RoutesRoles se monta en /roles: cualquier sesión completa puede ver qué
// roles existen y cuáles puede asignar.
func (h *Handler) RoutesRoles(r chi.Router) {
	r.Use(h.auth.Requerir)
	r.Get("/", h.roles)
}

// Routes se monta en /usuarios.
func (h *Handler) Routes(r chi.Router) {
	r.Use(h.auth.RequerirPermiso(auth.PermUsuariosAdministrar))

	r.Get("/", h.listar)
	r.Post("/", h.crear)
	r.Get("/{id}", h.obtener)
	r.Patch("/{id}", h.editar)
	r.Put("/{id}/rol", h.cambiarRol)
	r.Post("/{id}/activar", h.activar)
	r.Post("/{id}/desactivar", h.desactivar)
	r.Post("/{id}/password", h.resetearPassword)
	r.Post("/{id}/sesiones/revocar", h.revocarSesiones)
	r.Post("/{id}/2fa/desactivar", h.desactivar2FA)
	r.Put("/{id}/permisos", h.asignarPermisos)
}

// RoutesPerfiles se monta en /perfiles: perfiles de permisos del equipo de la cuenta.
func (h *Handler) RoutesPerfiles(r chi.Router) {
	r.Use(h.auth.RequerirPermiso(auth.PermUsuariosAdministrar))
	r.Get("/", h.listarPerfiles)
	r.Get("/modulos", h.modulos)
	r.Post("/", h.crearPerfil)
	r.Get("/{id}", h.obtenerPerfil)
	r.Put("/{id}", h.editarPerfil)
}

type perfilRequest struct {
	Nombre   string         `json:"nombre"`
	Permisos []auth.Permiso `json:"permisos"`
}

// modulos: la tabla de módulos asignables (para armar el editor de perfiles).
func (h *Handler) modulos(w http.ResponseWriter, r *http.Request) {
	httpx.WriteJSON(w, http.StatusOK, auth.Modulos)
}

func (h *Handler) listarPerfiles(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	ps, err := h.svc.ListarPerfiles(r.Context(), s)
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, ps)
}

func (h *Handler) obtenerPerfil(w http.ResponseWriter, r *http.Request) {
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	s, _ := auth.SesionDe(r.Context())
	p, err := h.svc.ObtenerPerfil(r.Context(), s, id)
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, p)
}

func (h *Handler) crearPerfil(w http.ResponseWriter, r *http.Request) {
	var req perfilRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	s, _ := auth.SesionDe(r.Context())
	p, err := h.svc.CrearPerfil(r.Context(), s, req.Nombre, req.Permisos, auth.MetaDe(r))
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, p)
}

func (h *Handler) editarPerfil(w http.ResponseWriter, r *http.Request) {
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var req perfilRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	s, _ := auth.SesionDe(r.Context())
	p, err := h.svc.EditarPerfil(r.Context(), s, id, req.Nombre, req.Permisos, auth.MetaDe(r))
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, p)
}

type permisosRequest struct {
	PerfilID    *int64  `json:"perfil_id"`
	SucursalIDs []int64 `json:"sucursal_ids"`
}

func (h *Handler) asignarPermisos(w http.ResponseWriter, r *http.Request) {
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var req permisosRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	s, _ := auth.SesionDe(r.Context())
	u, err := h.svc.AsignarPermisos(r.Context(), s, id, req.PerfilID, req.SucursalIDs, auth.MetaDe(r))
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, respuesta(u))
}

// ---------------------------------------------------------------------------
// Respuestas
// ---------------------------------------------------------------------------

type usuarioResponse struct {
	ID                  int64         `json:"id"`
	Nombre              string        `json:"nombre"`
	Email               *string       `json:"email"`
	Telefono            *string       `json:"telefono"`
	Rol                 db.RolUsuario `json:"rol"`
	ProveedorID         *int64        `json:"proveedor_id"`
	ClienteID           *int64        `json:"cliente_id"`
	Activo              bool          `json:"activo"`
	DosPasos            bool          `json:"dos_pasos"`
	DebeCambiarPassword bool          `json:"debe_cambiar_password"`
	UltimoAccesoEn      *time.Time    `json:"ultimo_acceso_en"`
	CreadoEn            time.Time     `json:"creado_en"`
	PerfilID            *int64        `json:"perfil_id"`
	PerfilNombre        *string       `json:"perfil_nombre"`
	Sucursales          []int64       `json:"sucursales"`
}

func respuesta(u Usuario) usuarioResponse {
	return usuarioResponse(u)
}

type paginaResponse struct {
	Items     []usuarioResponse `json:"items"`
	Total     int64             `json:"total"`
	Pagina    int32             `json:"pagina"`
	PorPagina int32             `json:"por_pagina"`
}

type rolResponse struct {
	Rol         db.RolUsuario  `json:"rol"`
	Descripcion string         `json:"descripcion"`
	Canal       db.CanalSesion `json:"canal"`
	Permisos    []auth.Permiso `json:"permisos"`
	Asignable   bool           `json:"asignable"`
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

func (h *Handler) roles(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	roles := h.svc.Roles(s)
	res := make([]rolResponse, len(roles))
	for i, x := range roles {
		res[i] = rolResponse(x)
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) listar(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	f := Filtro{Busqueda: q.Get("q")}

	if v := q.Get("rol"); v != "" {
		rol := db.RolUsuario(v)
		if !rol.Valid() {
			httpx.WriteValidacion(w, "rol", "Rol inválido")
			return
		}
		f.Rol = &rol
	}
	if v := q.Get("proveedor_id"); v != "" {
		id, err := strconv.ParseInt(v, 10, 64)
		if err != nil || id <= 0 {
			httpx.WriteValidacion(w, "proveedor_id", "Distribuidora inválida")
			return
		}
		f.ProveedorID = &id
	}
	if v := q.Get("activo"); v != "" {
		b, err := strconv.ParseBool(v)
		if err != nil {
			httpx.WriteValidacion(w, "activo", "Debe ser true o false")
			return
		}
		f.Activo = &b
	}

	pagina := entero(q.Get("pagina"), 1, 1, 1<<20)
	porPagina := entero(q.Get("por_pagina"), porPaginaDefecto, 1, porPaginaMaximo)
	f.Limite, f.Desde = porPagina, (pagina-1)*porPagina

	s, _ := auth.SesionDe(r.Context())
	usuarios, total, err := h.svc.Listar(r.Context(), s, f)
	if err != nil {
		h.error(w, r, err)
		return
	}
	items := make([]usuarioResponse, len(usuarios))
	for i, u := range usuarios {
		items[i] = respuesta(u)
	}
	httpx.WriteJSON(w, http.StatusOK, paginaResponse{Items: items, Total: total, Pagina: pagina, PorPagina: porPagina})
}

func (h *Handler) obtener(w http.ResponseWriter, r *http.Request) {
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	s, _ := auth.SesionDe(r.Context())
	u, err := h.svc.Obtener(r.Context(), s, id)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, respuesta(u))
}

type crearRequest struct {
	Nombre      string        `json:"nombre"`
	Email       string        `json:"email"`
	Telefono    string        `json:"telefono"`
	Password    string        `json:"password"`
	Rol         db.RolUsuario `json:"rol"`
	ProveedorID *int64        `json:"proveedor_id"`
	ClienteID   *int64        `json:"cliente_id"`
}

func (h *Handler) crear(w http.ResponseWriter, r *http.Request) {
	var req crearRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	s, _ := auth.SesionDe(r.Context())
	u, err := h.svc.Crear(r.Context(), s, Nuevo(req), auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, respuesta(u))
}

type editarRequest struct {
	Nombre   string `json:"nombre"`
	Email    string `json:"email"`
	Telefono string `json:"telefono"`
}

func (h *Handler) editar(w http.ResponseWriter, r *http.Request) {
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var req editarRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	s, _ := auth.SesionDe(r.Context())
	u, err := h.svc.Editar(r.Context(), s, id, Datos(req), auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, respuesta(u))
}

type rolRequest struct {
	Rol         db.RolUsuario `json:"rol"`
	ProveedorID *int64        `json:"proveedor_id"`
	ClienteID   *int64        `json:"cliente_id"`
}

func (h *Handler) cambiarRol(w http.ResponseWriter, r *http.Request) {
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var req rolRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	s, _ := auth.SesionDe(r.Context())
	u, err := h.svc.CambiarRol(r.Context(), s, id, req.Rol, req.ProveedorID, req.ClienteID, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, respuesta(u))
}

func (h *Handler) activar(w http.ResponseWriter, r *http.Request) {
	h.cambiarActivo(w, r, true)
}

func (h *Handler) desactivar(w http.ResponseWriter, r *http.Request) {
	h.cambiarActivo(w, r, false)
}

func (h *Handler) cambiarActivo(w http.ResponseWriter, r *http.Request, activo bool) {
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	s, _ := auth.SesionDe(r.Context())
	u, err := h.svc.CambiarActivo(r.Context(), s, id, activo, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, respuesta(u))
}

type resetRequest struct {
	PasswordTemporal string `json:"password_temporal"`
}

func (h *Handler) resetearPassword(w http.ResponseWriter, r *http.Request) {
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var req resetRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	s, _ := auth.SesionDe(r.Context())
	if err := h.svc.ResetearPassword(r.Context(), s, id, req.PasswordTemporal, auth.MetaDe(r)); err != nil {
		h.error(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type cantidadResponse struct {
	Cerradas int64 `json:"cerradas"`
}

func (h *Handler) revocarSesiones(w http.ResponseWriter, r *http.Request) {
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	s, _ := auth.SesionDe(r.Context())
	n, err := h.svc.RevocarSesiones(r.Context(), s, id, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, cantidadResponse{Cerradas: n})
}

func (h *Handler) desactivar2FA(w http.ResponseWriter, r *http.Request) {
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	s, _ := auth.SesionDe(r.Context())
	if err := h.svc.Desactivar2FA(r.Context(), s, id, auth.MetaDe(r)); err != nil {
		h.error(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---------------------------------------------------------------------------
// Ayudas
// ---------------------------------------------------------------------------

func (h *Handler) error(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, ErrSobreSiMismo):
		httpx.WriteError(w, http.StatusConflict, "sobre_si_mismo", "No puedes hacer esto sobre tu propia cuenta")
	case errors.Is(err, ErrUltimoSuperadmin):
		httpx.WriteError(w, http.StatusConflict, "ultimo_superadmin", "Debe quedar al menos un superadmin activo")
	default:
		h.auth.ResponderError(w, r, err)
	}
}

func idDeRuta(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "id inválido")
		return 0, false
	}
	return id, true
}

func entero(v string, defecto, minimo, maximo int32) int32 {
	n, err := strconv.ParseInt(v, 10, 32)
	if err != nil {
		return defecto
	}
	return min(max(int32(n), minimo), maximo)
}
