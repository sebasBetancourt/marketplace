package mora

import (
	"errors"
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

// Routes se monta en /mora.
func (h *Handler) Routes(r chi.Router) {
	// La usura la consulta cualquiera del panel con sesión; la registra el superadmin.
	r.With(h.auth.Requerir).Get("/usura", h.usuras)
	r.With(h.auth.Requerir).Post("/usura", h.registrarUsura)

	r.With(h.auth.RequerirAlgunPermiso(auth.PermSucursalesAdministrar, auth.PermCarteraVer)).Get("/config", h.config)
	r.With(h.auth.RequerirPermiso(auth.PermSucursalesAdministrar)).Put("/sucursales/{id}", h.configurarSucursal)

	r.Group(func(r chi.Router) {
		r.Use(h.auth.RequerirPermiso(auth.PermCarteraVer))
		r.Get("/intereses", h.listar)
		r.Get("/clientes/{id}/tasa", h.tasa)
	})
	r.Group(func(r chi.Router) {
		r.Use(h.auth.RequerirPermiso(auth.PermCarteraGestionar))
		r.Put("/clientes/{id}/tasa", h.fijarTasa)
		r.Post("/intereses/{id}/aprobar", h.aprobar)
		r.Post("/intereses/aprobar", h.aprobarVarios)
		r.Post("/intereses/{id}/descartar", h.descartar)
		r.Post("/calcular", h.calcular)
	})
}

func (h *Handler) error(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, ErrSoloCuenta):
		httpx.WriteError(w, http.StatusForbidden, "sin_permiso", "Los intereses de mora los maneja cada distribuidora.")
	case errors.Is(err, ErrSoloPlataforma):
		httpx.WriteError(w, http.StatusForbidden, "sin_permiso", "La tasa de usura la registra la plataforma.")
	case errors.Is(err, ErrNoPropuesto):
		httpx.WriteError(w, http.StatusConflict, "interes_resuelto", "Estos intereses ya se aprobaron o se descartaron.")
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

func sucursalDeConsulta(r *http.Request) *int64 {
	if v, err := strconv.ParseInt(r.URL.Query().Get("sucursal"), 10, 64); err == nil && v > 0 {
		return &v
	}
	return nil
}

func decodificar(w http.ResponseWriter, r *http.Request, v any) bool {
	if err := httpx.DecodeJSON(w, r, v); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return false
	}
	return true
}

func (h *Handler) usuras(w http.ResponseWriter, r *http.Request) {
	res, err := h.svc.Usuras(r.Context())
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

type usuraRequest struct {
	VigenteDesde string `json:"vigente_desde"`
	TasaEA       int32  `json:"tasa_ea"`
}

func (h *Handler) registrarUsura(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var in usuraRequest
	if !decodificar(w, r, &in) {
		return
	}
	if err := h.svc.RegistrarUsura(r.Context(), s, in.VigenteDesde, in.TasaEA, auth.MetaDe(r)); err != nil {
		h.error(w, r, err)
		return
	}
	h.usuras(w, r)
}

func (h *Handler) config(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	res, err := h.svc.Config(r.Context(), s)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) configurarSucursal(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var in DatosSucursal
	if !decodificar(w, r, &in) {
		return
	}
	if err := h.svc.ConfigurarSucursal(r.Context(), s, id, in, auth.MetaDe(r)); err != nil {
		h.error(w, r, err)
		return
	}
	h.config(w, r)
}

func (h *Handler) tasa(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	suc := sucursalDeConsulta(r)
	if suc == nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "falta la sucursal")
		return
	}
	res, err := h.svc.Tasa(r.Context(), s, id, *suc)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

type tasaRequest struct {
	SucursalID int64  `json:"sucursal_id"`
	Tasa       *int32 `json:"tasa"` // null = la de la sucursal
}

func (h *Handler) fijarTasa(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var in tasaRequest
	if !decodificar(w, r, &in) {
		return
	}
	res, err := h.svc.FijarTasa(r.Context(), s, id, in.SucursalID, in.Tasa, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) listar(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	q := r.URL.Query()
	pagina, _ := strconv.ParseInt(q.Get("pagina"), 10, 32)
	res, err := h.svc.Listar(r.Context(), s, sucursalDeConsulta(r), q.Get("estado"), int32(pagina))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) aprobar(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	res, err := h.svc.Aprobar(r.Context(), s, id, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

type idsRequest struct {
	IDs []int64 `json:"ids"`
}

func (h *Handler) aprobarVarios(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var in idsRequest
	if !decodificar(w, r, &in) {
		return
	}
	res, err := h.svc.AprobarVarios(r.Context(), s, in.IDs, auth.MetaDe(r))
	if err != nil && len(res) == 0 {
		h.error(w, r, err)
		return
	}
	out := map[string]any{"aprobados": res}
	if err != nil {
		out["error"] = err.Error()
	}
	httpx.WriteJSON(w, http.StatusOK, out)
}

type motivoRequest struct {
	Motivo string `json:"motivo"`
}

func (h *Handler) descartar(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var in motivoRequest
	if !decodificar(w, r, &in) {
		return
	}
	if err := h.svc.Descartar(r.Context(), s, id, in.Motivo, auth.MetaDe(r)); err != nil {
		h.error(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// calcular corre la tarea ya para la cuenta de la sesión (no espera a la hora).
func (h *Handler) calcular(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	prov, err := cuentaDe(s)
	if err != nil {
		h.error(w, r, err)
		return
	}
	res, err := h.svc.Calcular(r.Context(), &prov)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}
