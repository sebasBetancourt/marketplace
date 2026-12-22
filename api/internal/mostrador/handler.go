package mostrador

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

// Routes se monta en /mostrador (D15): ver con mostrador:ver; vender, anular y
// devolver con mostrador:vender.
func (h *Handler) Routes(r chi.Router) {
	ver := h.auth.RequerirPermiso(auth.PermMostradorVer)
	vende := h.auth.RequerirPermiso(auth.PermMostradorVender)
	r.With(vende).Get("/productos", h.buscar)
	r.With(vende).Post("/ventas", h.vender)
	r.With(ver).Get("/ventas", h.listar)
	r.With(ver).Get("/ventas/{id}", h.obtener)
	r.With(vende).Post("/ventas/{id}/anular", h.anular)
	r.With(vende).Post("/ventas/{id}/devoluciones", h.devolver)
}

func (h *Handler) error(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, ErrSoloCuenta):
		httpx.WriteError(w, http.StatusForbidden, "sin_permiso", "El mostrador es de cada distribuidora.")
	case errors.Is(err, ErrYaAnulada):
		httpx.WriteError(w, http.StatusConflict, "venta_anulada", "La venta está anulada.")
	case errors.Is(err, ErrFueraDePlazo):
		httpx.WriteError(w, http.StatusConflict, "fuera_de_plazo", "Una venta se anula hasta 2 días después. Registra una devolución.")
	case errors.Is(err, ErrFacturada):
		httpx.WriteError(w, http.StatusConflict, "facturada", "La venta está facturada: no se anula, se corrige con una nota crédito.")
	case errors.Is(err, ErrConDevolucion):
		httpx.WriteError(w, http.StatusConflict, "con_devolucion", "La venta ya tiene devoluciones: devuelve lo que falta.")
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

func numero(r *http.Request, nombre string) *int64 {
	if v, err := strconv.ParseInt(r.URL.Query().Get(nombre), 10, 64); err == nil && v > 0 {
		return &v
	}
	return nil
}

func (h *Handler) buscar(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	res, err := h.svc.Buscar(r.Context(), s, numero(r, "sucursal"), r.URL.Query().Get("q"))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": res})
}

func (h *Handler) vender(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var in NuevaVenta
	if err := httpx.DecodeJSON(w, r, &in); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	v, err := h.svc.Vender(r.Context(), s, in, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, v)
}

func (h *Handler) listar(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	f := FiltroVentas{SucursalID: numero(r, "sucursal"), TurnoID: numero(r, "turno"), Q: r.URL.Query().Get("q")}
	if p := numero(r, "pagina"); p != nil {
		f.Pagina = int32(min(*p, 100_000))
	}
	res, err := h.svc.Listar(r.Context(), s, f)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) obtener(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	v, err := h.svc.Obtener(r.Context(), s, id)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, v)
}

func (h *Handler) anular(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var req struct {
		Motivo string `json:"motivo"`
	}
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	v, err := h.svc.Anular(r.Context(), s, id, req.Motivo, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, v)
}

func (h *Handler) devolver(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var in NuevaDevolucion
	if err := httpx.DecodeJSON(w, r, &in); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	v, err := h.svc.Devolver(r.Context(), s, id, in, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, v)
}
