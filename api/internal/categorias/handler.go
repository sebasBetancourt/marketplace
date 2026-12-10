package categorias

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

// Routes se monta en /categorias.
func (h *Handler) Routes(r chi.Router) {
	// Pública: las categorías activas son la navegación de la tienda.
	r.Get("/", h.activas)

	r.Group(func(r chi.Router) {
		r.Use(h.auth.RequerirPermiso(auth.PermCategoriasAdministrar))
		r.Get("/todas", h.todas)
		r.Post("/", h.crear)
		r.Put("/{id}", h.editar)
	})
}

type categoriaResponse struct {
	ID        int64  `json:"id"`
	Nombre    string `json:"nombre"`
	Slug      string `json:"slug"`
	PadreID   *int64 `json:"padre_id"`
	Activa    bool   `json:"activa"`
	Productos int64  `json:"productos"`
}

func respuestas(cs []Categoria) []categoriaResponse {
	res := make([]categoriaResponse, len(cs))
	for i, c := range cs {
		res[i] = categoriaResponse(c)
	}
	return res
}

func (h *Handler) activas(w http.ResponseWriter, r *http.Request) {
	cs, err := h.svc.Activas(r.Context())
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, respuestas(cs))
}

func (h *Handler) todas(w http.ResponseWriter, r *http.Request) {
	cs, err := h.svc.Todas(r.Context())
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, respuestas(cs))
}

type datosRequest struct {
	Nombre  string `json:"nombre"`
	PadreID *int64 `json:"padre_id"`
	Activa  *bool  `json:"activa"` // al crear se ignora: nace activa
}

func (h *Handler) crear(w http.ResponseWriter, r *http.Request) {
	var req datosRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	s, _ := auth.SesionDe(r.Context())
	c, err := h.svc.Crear(r.Context(), s, Datos{Nombre: req.Nombre, PadreID: req.PadreID, Activa: true}, auth.MetaDe(r))
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, categoriaResponse(c))
}

func (h *Handler) editar(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "id inválido")
		return
	}
	var req datosRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	activa := true
	if req.Activa != nil {
		activa = *req.Activa
	}
	s, _ := auth.SesionDe(r.Context())
	c, err := h.svc.Editar(r.Context(), s, id, Datos{Nombre: req.Nombre, PadreID: req.PadreID, Activa: activa}, auth.MetaDe(r))
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, categoriaResponse(c))
}
