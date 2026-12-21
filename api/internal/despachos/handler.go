package despachos

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/httpx"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/limite"
)

// Límite de la guía pública (enlace externo): por IP, para que nadie pruebe tokens.
const (
	limitePublica  = 30
	ventanaPublica = time.Minute
)

type Handler struct {
	svc  *Service
	auth *auth.Handler
}

func NuevoHandler(svc *Service, authHandler *auth.Handler) *Handler {
	return &Handler{svc: svc, auth: authHandler}
}

// RoutesDespachos se monta en /despachos.
func (h *Handler) RoutesDespachos(r chi.Router) {
	r.With(h.auth.RequerirPermiso(auth.PermDespachosVer)).Get("/", h.despachos)
	r.With(h.auth.RequerirAlgunPermiso(auth.PermDespachosGestionar, auth.PermPedidosGestionar)).Post("/{id}/guia", h.generar)
}

// RoutesGuias se monta en /guias.
func (h *Handler) RoutesGuias(r chi.Router) {
	r.With(limite.PorIP(limitePublica, ventanaPublica)).Get("/publica/{token}", h.publica)
	r.With(h.auth.RequerirAlgunPermiso(auth.PermDespachosVer, auth.PermPedidosVer)).Get("/{id}", h.obtener)
	r.Group(func(r chi.Router) {
		r.Use(h.auth.RequerirAlgunPermiso(auth.PermDespachosGestionar, auth.PermPedidosGestionar))
		r.Post("/{id}/anular", h.anular)
		r.Post("/{id}/enlace", h.compartir)
	})
}

// RoutesTienda se agrega a /ferreteria: la ferretería ve sus guías.
func (h *Handler) RoutesTienda(r chi.Router) {
	r.Get("/guias/{id}", h.deCliente)
}

func (h *Handler) error(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, ErrSoloCuenta):
		httpx.WriteError(w, http.StatusForbidden, "sin_permiso", "Las guías las genera cada distribuidora.")
	case errors.Is(err, ErrYaTieneGuia):
		httpx.WriteError(w, http.StatusConflict, "ya_tiene_guia", "Este pedido ya tiene una guía. Anúlala para generar otra.")
	case errors.Is(err, ErrGuiaAnulada):
		httpx.WriteError(w, http.StatusConflict, "guia_anulada", "La guía está anulada.")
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

func (h *Handler) despachos(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var sucursal *int64
	if v, err := strconv.ParseInt(r.URL.Query().Get("sucursal"), 10, 64); err == nil && v > 0 {
		sucursal = &v
	}
	var conGuia *bool
	switch r.URL.Query().Get("guia") {
	case "":
	case "con":
		v := true
		conGuia = &v
	case "sin":
		v := false
		conGuia = &v
	default:
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "guia debe ser con o sin")
		return
	}
	res, err := h.svc.Despachos(r.Context(), s, sucursal, conGuia)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": res})
}

func (h *Handler) generar(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var in DatosDespachador
	if err := httpx.DecodeJSON(w, r, &in); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	res, err := h.svc.Generar(r.Context(), s, id, in, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, res)
}

func (h *Handler) obtener(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	res, err := h.svc.Obtener(r.Context(), s, id)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) anular(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var in struct {
		Motivo string `json:"motivo"`
	}
	if err := httpx.DecodeJSON(w, r, &in); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	res, err := h.svc.Anular(r.Context(), s, id, in.Motivo, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) compartir(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	res, err := h.svc.Compartir(r.Context(), s, id, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, res)
}

func (h *Handler) publica(w http.ResponseWriter, r *http.Request) {
	res, err := h.svc.Publica(r.Context(), chi.URLParam(r, "token"))
	if errors.Is(err, auth.ErrNoEncontrado) {
		httpx.WriteError(w, http.StatusNotFound, "enlace_invalido",
			"Este enlace ya no está disponible: el pedido se entregó, la guía se anuló o el enlace venció.")
		return
	}
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) deCliente(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	if s.ClienteID == nil {
		httpx.WriteError(w, http.StatusForbidden, "sin_permiso", "Ingresa con una cuenta de ferretería.")
		return
	}
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	res, err := h.svc.DeCliente(r.Context(), *s.ClienteID, id)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}
