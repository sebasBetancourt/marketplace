package sucursales

import (
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"

	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/httpx"
)

type Handler struct {
	svc  *Service
	auth *auth.Handler
}

func NuevoHandler(svc *Service, authHandler *auth.Handler) *Handler {
	return &Handler{svc: svc, auth: authHandler}
}

// Routes se monta en /sucursales.
func (h *Handler) Routes(r chi.Router) {
	// Cualquier usuario del panel ve las sucursales que tiene asignadas (el selector).
	r.Group(func(r chi.Router) {
		r.Use(h.auth.Requerir)
		r.Get("/", h.listar)
		r.Get("/{id}", h.obtener)
	})
	r.Group(func(r chi.Router) {
		r.Use(h.auth.RequerirPermiso(auth.PermSucursalesAdministrar))
		r.Post("/", h.crear)
		r.Put("/{id}", h.editar)
		r.Post("/{id}/activar", h.activar)
		r.Post("/{id}/desactivar", h.desactivar)
	})
}

func idDeRuta(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "id inválido")
		return 0, false
	}
	return id, true
}

// listar: ?proveedor_id= solo lo usa el superadmin.
func (h *Handler) listar(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	if s.ClienteID != nil {
		httpx.WriteError(w, http.StatusForbidden, "sin_permiso", "No tienes permiso para esta acción")
		return
	}
	var prov *int64
	if v, err := strconv.ParseInt(r.URL.Query().Get("proveedor_id"), 10, 64); err == nil && v > 0 {
		prov = &v
	}
	res, err := h.svc.Listar(r.Context(), s, prov)
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) obtener(w http.ResponseWriter, r *http.Request) {
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	s, _ := auth.SesionDe(r.Context())
	if s.ClienteID != nil {
		httpx.WriteError(w, http.StatusForbidden, "sin_permiso", "No tienes permiso para esta acción")
		return
	}
	res, err := h.svc.Obtener(r.Context(), s, id)
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) crear(w http.ResponseWriter, r *http.Request) {
	var in Datos
	if err := httpx.DecodeJSON(w, r, &in); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	s, _ := auth.SesionDe(r.Context())
	res, err := h.svc.Crear(r.Context(), s, in, auth.MetaDe(r))
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, res)
}

func (h *Handler) editar(w http.ResponseWriter, r *http.Request) {
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var in Datos
	if err := httpx.DecodeJSON(w, r, &in); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	s, _ := auth.SesionDe(r.Context())
	res, err := h.svc.Editar(r.Context(), s, id, in, auth.MetaDe(r))
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) activar(w http.ResponseWriter, r *http.Request)    { h.cambiarActiva(w, r, true) }
func (h *Handler) desactivar(w http.ResponseWriter, r *http.Request) { h.cambiarActiva(w, r, false) }

func (h *Handler) cambiarActiva(w http.ResponseWriter, r *http.Request, activa bool) {
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	s, _ := auth.SesionDe(r.Context())
	res, err := h.svc.CambiarActiva(r.Context(), s, id, activa, auth.MetaDe(r))
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}
