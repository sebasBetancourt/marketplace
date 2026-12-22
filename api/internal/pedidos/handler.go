package pedidos

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"

	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/bonos"
	"github.com/sebasBetancourt/marketplace/api/internal/caja"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/httpx"
)

const (
	porPaginaDefecto = 20
	porPaginaMaximo  = 100
)

type Handler struct {
	svc  *Service
	auth *auth.Handler
}

func NuevoHandler(svc *Service, authHandler *auth.Handler) *Handler {
	return &Handler{svc: svc, auth: authHandler}
}

// Routes se monta en /pedidos.
func (h *Handler) Routes(r chi.Router) {
	// Ferretería (tienda).
	r.With(h.auth.RequerirPermiso(auth.PermPedidosCrear)).Post("/", h.crear)
	r.Route("/mios", func(r chi.Router) {
		r.Use(h.auth.RequerirPermiso(auth.PermPedidosCrear))
		r.Get("/", h.listarMios)
		r.Get("/entrega", h.entrega)
		r.Get("/{id}", h.obtenerMio)
		r.Post("/subpedidos/{id}/cancelar", h.cancelarMio)
	})

	// Distribuidora y plataforma (dashboard). El {id} es el del subpedido.
	r.Group(func(r chi.Router) {
		r.Use(h.auth.RequerirPermiso(auth.PermPedidosVer))
		r.Get("/", h.bandeja)
		r.Get("/{id}", h.obtenerPanel)
	})
	r.Group(func(r chi.Router) {
		r.Use(h.auth.RequerirPermiso(auth.PermPedidosGestionar))
		r.Post("/{id}/estado", h.cambiarEstado)
		r.Put("/{id}/precios", h.editarPrecios)
	})
	// Pedidos confirmados antes de la cartera (docs/plan-fase3-cartera.md, D12).
	r.With(h.auth.RequerirPermiso(auth.PermCarteraGestionar)).Post("/{id}/cartera", h.registrarEnCartera)
}

func (h *Handler) responderError(w http.ResponseWriter, r *http.Request, err error) {
	var noDisp *NoDisponiblesError
	var sinSaldo *bonos.SaldoInsuficienteError
	var bloqueado *BloqueadoError
	switch {
	case errors.As(err, &sinSaldo):
		httpx.WriteError(w, http.StatusUnprocessableEntity, "saldo_insuficiente", sinSaldo.Error())
	case errors.As(err, &bloqueado):
		httpx.WriteJSON(w, http.StatusUnprocessableEntity, map[string]any{"error": map[string]any{
			"code":     "cliente_bloqueado",
			"message":  bloqueado.Error(),
			"bloqueos": bloqueado.Bloqueos,
		}})
	case errors.As(err, &noDisp):
		httpx.WriteJSON(w, http.StatusConflict, map[string]any{"error": map[string]any{
			"code":      "productos_no_disponibles",
			"message":   "Hay productos en tu carrito que ya no están disponibles. Quítalos para enviar el pedido.",
			"productos": noDisp.ProductoIDs,
		}})
	case errors.Is(err, ErrCarritoVacio):
		httpx.WriteError(w, http.StatusUnprocessableEntity, "carrito_vacio", "Tu carrito está vacío. Agrega productos para hacer un pedido.")
	case errors.Is(err, ErrTransicionInvalida):
		httpx.WriteError(w, http.StatusConflict, "transicion_invalida", "El pedido ya cambió de estado. Recarga para ver cómo está.")
	case errors.Is(err, ErrFaltanPrecios):
		httpx.WriteError(w, http.StatusUnprocessableEntity, "faltan_precios", "Pon el precio acordado de todos los productos antes de confirmar.")
	case errors.Is(err, ErrYaEnCartera):
		httpx.WriteError(w, http.StatusConflict, "ya_en_cartera", "Este pedido ya tiene su forma de pago registrada.")
	case errors.Is(err, ErrPreciosCerrados):
		httpx.WriteError(w, http.StatusConflict, "precios_cerrados", "Los precios ya no se pueden cambiar: el pedido está confirmado o cerrado.")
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

func clienteDe(w http.ResponseWriter, r *http.Request) (auth.Sesion, bool) {
	s, _ := auth.SesionDe(r.Context())
	if s.ClienteID == nil {
		httpx.WriteError(w, http.StatusForbidden, "sin_permiso", "Ingresa con una cuenta de ferretería")
		return s, false
	}
	return s, true
}

func paginacion(r *http.Request) (pagina, porPagina int32) {
	q := r.URL.Query()
	pagina = entero(q.Get("pagina"), 1, 1, 1<<20)
	porPagina = entero(q.Get("por_pagina"), porPaginaDefecto, 1, porPaginaMaximo)
	return pagina, porPagina
}

func entero(v string, defecto, minimo, maximo int32) int32 {
	n, err := strconv.ParseInt(v, 10, 32)
	if err != nil {
		return defecto
	}
	return min(max(int32(n), minimo), maximo)
}

// ---------------------------------------------------------------------------
// Ferretería
// ---------------------------------------------------------------------------

type crearRequest struct {
	DireccionEntrega string `json:"direccion_entrega"`
	Notas            string `json:"notas"`
	// Saldo de la billetera que se usa con cada distribuidora (por slug).
	Bonos []struct {
		Proveedor string `json:"proveedor"`
		Monto     int64  `json:"monto"`
	} `json:"bonos"`
}

func (h *Handler) crear(w http.ResponseWriter, r *http.Request) {
	s, ok := clienteDe(w, r)
	if !ok {
		return
	}
	var req crearRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	usos := make([]UsoBono, len(req.Bonos))
	for i, b := range req.Bonos {
		usos[i] = UsoBono{Proveedor: b.Proveedor, Monto: b.Monto}
	}
	id, err := h.svc.Crear(r.Context(), s, req.DireccionEntrega, req.Notas, usos, auth.MetaDe(r))
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	p, err := h.svc.ObtenerMio(r.Context(), *s.ClienteID, id)
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, p)
}

func (h *Handler) entrega(w http.ResponseWriter, r *http.Request) {
	s, ok := clienteDe(w, r)
	if !ok {
		return
	}
	d, err := h.svc.Entrega(r.Context(), *s.ClienteID)
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, d)
}

type paginaPedidosResponse struct {
	Items     []PedidoResumen `json:"items"`
	Total     int64           `json:"total"`
	Pagina    int32           `json:"pagina"`
	PorPagina int32           `json:"por_pagina"`
}

func (h *Handler) listarMios(w http.ResponseWriter, r *http.Request) {
	s, ok := clienteDe(w, r)
	if !ok {
		return
	}
	pagina, porPagina := paginacion(r)
	items, total, err := h.svc.ListarMios(r.Context(), *s.ClienteID, porPagina, (pagina-1)*porPagina)
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, paginaPedidosResponse{Items: items, Total: total, Pagina: pagina, PorPagina: porPagina})
}

func (h *Handler) obtenerMio(w http.ResponseWriter, r *http.Request) {
	s, ok := clienteDe(w, r)
	if !ok {
		return
	}
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	p, err := h.svc.ObtenerMio(r.Context(), *s.ClienteID, id)
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, p)
}

type motivoRequest struct {
	Motivo string `json:"motivo"`
}

func (h *Handler) cancelarMio(w http.ResponseWriter, r *http.Request) {
	s, ok := clienteDe(w, r)
	if !ok {
		return
	}
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var req motivoRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	if err := h.svc.CancelarMio(r.Context(), s, id, req.Motivo, auth.MetaDe(r)); err != nil {
		h.responderError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

type bandejaResponse struct {
	Items     []FilaBandeja             `json:"items"`
	Total     int64                     `json:"total"`
	Pagina    int32                     `json:"pagina"`
	PorPagina int32                     `json:"por_pagina"`
	PorEstado map[db.EstadoPedido]int64 `json:"por_estado"`
}

func (h *Handler) bandeja(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	q := r.URL.Query()
	f := Filtro{Busqueda: q.Get("q"), SucursalID: sucursalDeConsulta(r)}
	if v := q.Get("estado"); v != "" {
		e := db.EstadoPedido(v)
		if !e.Valid() {
			httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "estado inválido")
			return
		}
		f.Estado = &e
	}
	pagina, porPagina := paginacion(r)
	f.Limite, f.Desde = porPagina, (pagina-1)*porPagina
	items, total, porEstado, err := h.svc.Bandeja(r.Context(), s, f)
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, bandejaResponse{Items: items, Total: total, Pagina: pagina, PorPagina: porPagina, PorEstado: porEstado})
}

func (h *Handler) obtenerPanel(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	p, err := h.svc.ObtenerPanel(r.Context(), s, id)
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, p)
}

type estadoRequest struct {
	Estado db.EstadoPedido `json:"estado"`
	Motivo string          `json:"motivo"`
	// Solo al confirmar. Sin ellos, la condición del cliente en la sucursal.
	FormaPago string `json:"forma_pago"`
	PlazoDias *int32 `json:"plazo_dias"`
	// Solo al entregar un pedido de contado: cómo lo pagaron (entra a la caja).
	Pagos []caja.Pago `json:"pagos"`
}

func (h *Handler) cambiarEstado(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var req estadoRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	if !req.Estado.Valid() {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "estado inválido")
		return
	}
	venta := VentaPedida{FormaPago: req.FormaPago, PlazoDias: req.PlazoDias, Pagos: req.Pagos}
	if err := h.svc.CambiarEstado(r.Context(), s, id, req.Estado, req.Motivo, venta, auth.MetaDe(r)); err != nil {
		h.responderError(w, r, err)
		return
	}
	h.obtenerPanel(w, r)
}

type preciosRequest struct {
	Items []struct {
		DetalleID      int64  `json:"detalle_id"`
		PrecioAcordado *int64 `json:"precio_acordado"`
	} `json:"items"`
}

func (h *Handler) editarPrecios(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var req preciosRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	items := make([]PrecioItem, len(req.Items))
	for i, it := range req.Items {
		items[i] = PrecioItem{DetalleID: it.DetalleID, PrecioAcordado: it.PrecioAcordado}
	}
	if err := h.svc.EditarPrecios(r.Context(), s, id, items, auth.MetaDe(r)); err != nil {
		h.responderError(w, r, err)
		return
	}
	h.obtenerPanel(w, r)
}

// sucursalDeConsulta lee ?sucursal= (la elegida en el selector del panel).
func sucursalDeConsulta(r *http.Request) *int64 {
	if v, err := strconv.ParseInt(r.URL.Query().Get("sucursal"), 10, 64); err == nil && v > 0 {
		return &v
	}
	return nil
}

type carteraRequest struct {
	FormaPago string `json:"forma_pago"`
	PlazoDias *int32 `json:"plazo_dias"`
}

// registrarEnCartera: forma de pago (y cuenta por cobrar, a crédito) de un
// subpedido confirmado o entregado antes de la cartera.
func (h *Handler) registrarEnCartera(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var req carteraRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	if err := h.svc.RegistrarEnCartera(r.Context(), s, id, VentaPedida{FormaPago: req.FormaPago, PlazoDias: req.PlazoDias}, auth.MetaDe(r)); err != nil {
		h.responderError(w, r, err)
		return
	}
	h.obtenerPanel(w, r)
}
