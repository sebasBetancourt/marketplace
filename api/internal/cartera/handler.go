package cartera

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

// Routes se monta en /cartera.
func (h *Handler) Routes(r chi.Router) {
	r.Group(func(r chi.Router) {
		r.Use(h.auth.RequerirPermiso(auth.PermCarteraVer))
		r.Get("/", h.resumen)
		r.Get("/clientes/{id}", h.estadoCuenta)
		r.Get("/recibos/{id}", h.recibo)
		r.Get("/cuentas/{id}/pago-final", h.pagoFinal)
	})
	r.Group(func(r chi.Router) {
		r.Use(h.auth.RequerirPermiso(auth.PermCarteraGestionar))
		r.Post("/recibos", h.crearRecibo)
		r.Post("/recibos/{id}/anular", h.anularRecibo)
		r.Post("/cuentas/{id}/anular", h.anularCuenta)
		r.Post("/saldo-favor/aplicar", h.aplicarFavor)
		r.Post("/saldo-favor/devolver", h.devolverFavor)
	})
}

// RoutesCuentasBancarias se monta en /cuentas-bancarias: las ve quien registra
// pagos; las crea y edita el dueño (quien administra las sucursales).
func (h *Handler) RoutesCuentasBancarias(r chi.Router) {
	r.With(h.auth.RequerirPermiso(auth.PermCarteraVer)).Get("/", h.cuentasBancarias)
	r.Group(func(r chi.Router) {
		r.Use(h.auth.RequerirPermiso(auth.PermSucursalesAdministrar))
		r.Post("/", h.crearCuentaBancaria)
		r.Put("/{id}", h.editarCuentaBancaria)
	})
}

func (h *Handler) error(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, ErrSoloCuenta):
		httpx.WriteError(w, http.StatusForbidden, "sin_permiso", "Los pagos y la cartera los registra cada distribuidora.")
	case errors.Is(err, ErrReciboAnulado):
		httpx.WriteError(w, http.StatusConflict, "recibo_anulado", "El recibo ya está anulado.")
	case errors.Is(err, ErrFavorUsado):
		httpx.WriteError(w, http.StatusConflict, "saldo_favor_usado",
			"El saldo a favor que dejó este recibo ya se usó o se devolvió. Deshaz eso antes de anularlo.")
	case errors.Is(err, ErrCuentaConAbonos):
		httpx.WriteError(w, http.StatusConflict, "cuenta_con_abonos",
			"La cuenta tiene abonos o saldo a favor aplicado. Anula primero esos recibos.")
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

func (h *Handler) resumen(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	q := r.URL.Query()
	filtro := q.Get("filtro")
	if filtro != "" && filtro != "vencidos" && filtro != "saldo_favor" {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "filtro debe ser vencidos o saldo_favor")
		return
	}
	res, err := h.svc.Resumen(r.Context(), s, FiltroCartera{SucursalID: sucursalDeConsulta(r), Busqueda: q.Get("q"), Filtro: filtro})
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) estadoCuenta(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	res, err := h.svc.EstadoCuenta(r.Context(), s, id, sucursalDeConsulta(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) recibo(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	res, err := h.svc.ObtenerRecibo(r.Context(), s, id)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) pagoFinal(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	res, err := h.svc.PagoFinal(r.Context(), s, id)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) crearRecibo(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var in NuevoRecibo
	if !decodificar(w, r, &in) {
		return
	}
	res, err := h.svc.CrearRecibo(r.Context(), s, in, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, res)
}

type motivoRequest struct {
	Motivo string `json:"motivo"`
}

func (h *Handler) anularRecibo(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var in motivoRequest
	if !decodificar(w, r, &in) {
		return
	}
	res, err := h.svc.AnularRecibo(r.Context(), s, id, in.Motivo, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) anularCuenta(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var in motivoRequest
	if !decodificar(w, r, &in) {
		return
	}
	if err := h.svc.AnularCuenta(r.Context(), s, id, in.Motivo, auth.MetaDe(r)); err != nil {
		h.error(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) aplicarFavor(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var in DatosAplicarFavor
	if !decodificar(w, r, &in) {
		return
	}
	if err := h.svc.AplicarSaldoFavor(r.Context(), s, in, auth.MetaDe(r)); err != nil {
		h.error(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) devolverFavor(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var in DatosDevolverFavor
	if !decodificar(w, r, &in) {
		return
	}
	if err := h.svc.DevolverSaldoFavor(r.Context(), s, in, auth.MetaDe(r)); err != nil {
		h.error(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) cuentasBancarias(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	res, err := h.svc.CuentasBancarias(r.Context(), s)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": res})
}

func (h *Handler) crearCuentaBancaria(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var in DatosCuentaBancaria
	if !decodificar(w, r, &in) {
		return
	}
	id, err := h.svc.CrearCuentaBancaria(r.Context(), s, in, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, map[string]any{"id": id})
}

func (h *Handler) editarCuentaBancaria(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var in DatosCuentaBancaria
	if !decodificar(w, r, &in) {
		return
	}
	if err := h.svc.EditarCuentaBancaria(r.Context(), s, id, in, auth.MetaDe(r)); err != nil {
		h.error(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
