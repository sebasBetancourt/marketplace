package proveedores

import (
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"

	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/httpx"
)

const (
	porPaginaDefecto = 50
	porPaginaMaximo  = 100
)

type Handler struct {
	svc  *Service
	auth *auth.Handler
}

func NuevoHandler(svc *Service, authHandler *auth.Handler) *Handler {
	return &Handler{svc: svc, auth: authHandler}
}

// Routes se monta en /proveedores.
func (h *Handler) Routes(r chi.Router) {
	// "Mi distribuidora" (rol proveedor).
	r.Group(func(r chi.Router) {
		r.Use(h.auth.RequerirPermiso(auth.PermDistribuidoraConfigurar))
		r.Get("/mia", h.mia)
		r.Put("/mia", h.editarMia)
	})
	// Plataforma (superadmin).
	r.Group(func(r chi.Router) {
		r.Use(h.auth.RequerirPermiso(auth.PermProveedoresAdministrar))
		r.Get("/", h.listar)
		r.Get("/{id}", h.obtener)
		r.Put("/{id}", h.editar)
		r.Post("/{id}/suspender", h.suspender)
		r.Post("/{id}/reactivar", h.reactivar)
	})
}

type paginaResponse struct {
	Items     []Fila                       `json:"items"`
	Total     int64                        `json:"total"`
	Pagina    int32                        `json:"pagina"`
	PorPagina int32                        `json:"por_pagina"`
	PorEstado map[db.EstadoProveedor]int64 `json:"por_estado"`
}

func (h *Handler) listar(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	f := Filtro{Busqueda: q.Get("q")}
	if v := q.Get("estado"); v != "" {
		e := db.EstadoProveedor(v)
		if !e.Valid() {
			httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "estado inválido")
			return
		}
		f.Estado = &e
	}
	pagina := entero(q.Get("pagina"), 1, 1, 1<<20)
	porPagina := entero(q.Get("por_pagina"), porPaginaDefecto, 1, porPaginaMaximo)
	f.Limite, f.Desde = porPagina, (pagina-1)*porPagina
	items, total, porEstado, err := h.svc.Listar(r.Context(), f)
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, paginaResponse{Items: items, Total: total, Pagina: pagina, PorPagina: porPagina, PorEstado: porEstado})
}

func (h *Handler) obtener(w http.ResponseWriter, r *http.Request) {
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	h.responder(w, r)(h.svc.Obtener(r.Context(), id))
}

func (h *Handler) mia(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	h.responder(w, r)(h.svc.Mia(r.Context(), s))
}

type datosRequest struct {
	Nombre             string                `json:"nombre"`
	NIT                string                `json:"nit"`
	Ciudad             string                `json:"ciudad"`
	Direccion          string                `json:"direccion"`
	WhatsApp           string                `json:"whatsapp"`
	Email              string                `json:"email"`
	VisibilidadPrecios db.VisibilidadPrecios `json:"visibilidad_precios"`
}

func (d datosRequest) datos() Datos {
	return Datos{
		Nombre: d.Nombre, NIT: d.NIT, Ciudad: d.Ciudad, Direccion: d.Direccion, WhatsApp: d.WhatsApp,
		Email: d.Email, VisibilidadPrecios: d.VisibilidadPrecios,
	}
}

func (h *Handler) editar(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var req datosRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	h.responder(w, r)(h.svc.Editar(r.Context(), s, id, req.datos(), auth.MetaDe(r)))
}

func (h *Handler) editarMia(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var req datosRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	h.responder(w, r)(h.svc.EditarMia(r.Context(), s, req.datos(), auth.MetaDe(r)))
}

type motivoRequest struct {
	Motivo string `json:"motivo"`
}

func (h *Handler) suspender(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var req motivoRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	h.responder(w, r)(h.svc.Suspender(r.Context(), s, id, req.Motivo, auth.MetaDe(r)))
}

func (h *Handler) reactivar(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	h.responder(w, r)(h.svc.Reactivar(r.Context(), s, id, auth.MetaDe(r)))
}

// responder escribe el detalle o el error.
func (h *Handler) responder(w http.ResponseWriter, r *http.Request) func(Detalle, error) {
	return func(d Detalle, err error) {
		if err != nil {
			h.auth.ResponderError(w, r, err)
			return
		}
		httpx.WriteJSON(w, http.StatusOK, d)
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
