package bonos

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/httpx"
)

type Handler struct {
	svc  *Service
	auth *auth.Handler
}

func NuevoHandler(svc *Service, authHandler *auth.Handler) *Handler {
	return &Handler{svc: svc, auth: authHandler}
}

// Routes se monta en /bonos.
func (h *Handler) Routes(r chi.Router) {
	r.Group(func(r chi.Router) {
		r.Use(h.auth.RequerirPermiso(auth.PermBonosVer))
		r.Get("/reglas", h.listar)
		r.Get("/reglas/{id}", h.obtener)
	})
	r.Group(func(r chi.Router) {
		r.Use(h.auth.RequerirPermiso(auth.PermBonosAdministrar))
		r.Post("/reglas", h.crear)
		r.Put("/reglas/{id}", h.editar)
		r.Post("/clientes/{id}/ajustes", h.ajustar)
	})
	r.With(h.auth.RequerirPermiso(auth.PermBonosVer)).Get("/clientes/{id}", h.billeteraPanel)
	r.With(h.auth.RequerirPermiso(auth.PermBonosVer)).Get("/reporte", h.reporte)
	// Público: las promociones de bono se muestran en la tienda.
	r.Get("/productos", h.escalones)
}

const maxIDsEscalones = 200

func (h *Handler) escalones(w http.ResponseWriter, r *http.Request) {
	var ids []int64
	for _, p := range strings.Split(r.URL.Query().Get("ids"), ",") {
		if p == "" {
			continue
		}
		id, err := strconv.ParseInt(p, 10, 64)
		if err != nil || id <= 0 {
			httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "ids inválidos")
			return
		}
		ids = append(ids, id)
	}
	if len(ids) > maxIDsEscalones {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "Máximo 200 productos por consulta")
		return
	}
	res := map[int64][]Escalon{}
	if len(ids) > 0 {
		var err error
		if res, err = h.svc.EscalonesDe(r.Context(), ids); err != nil {
			h.responderError(w, r, err)
			return
		}
	}
	w.Header().Set("Cache-Control", "public, max-age=60")
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"productos": res})
}

// RoutesBilletera se monta en /billetera: la billetera de la ferretería en la tienda.
func (h *Handler) RoutesBilletera(r chi.Router) {
	r.Use(h.auth.RequerirPermiso(auth.PermPedidosCrear))
	r.Get("/", h.billetera)
	r.Get("/movimientos", h.movimientos)
}

func clienteDe(w http.ResponseWriter, r *http.Request) (int64, bool) {
	s, _ := auth.SesionDe(r.Context())
	if s.ClienteID == nil {
		httpx.WriteError(w, http.StatusForbidden, "sin_permiso", "Ingresa con una cuenta de ferretería")
		return 0, false
	}
	return *s.ClienteID, true
}

func paginacion(r *http.Request) (pagina, porPagina int32) {
	pagina, porPagina = 1, 30
	if v, err := strconv.Atoi(r.URL.Query().Get("pagina")); err == nil && v >= 1 && v <= 1<<20 {
		pagina = int32(v)
	}
	if v, err := strconv.Atoi(r.URL.Query().Get("por_pagina")); err == nil && v >= 1 && v <= 100 {
		porPagina = int32(v)
	}
	return pagina, porPagina
}

func (h *Handler) billetera(w http.ResponseWriter, r *http.Request) {
	cliente, ok := clienteDe(w, r)
	if !ok {
		return
	}
	saldos, err := h.svc.Billetera(r.Context(), cliente, nil, nil)
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"saldos": saldos})
}

func (h *Handler) movimientos(w http.ResponseWriter, r *http.Request) {
	cliente, ok := clienteDe(w, r)
	if !ok {
		return
	}
	pagina, porPagina := paginacion(r)
	movs, err := h.svc.Movimientos(r.Context(), cliente, nil, nil, pagina, porPagina)
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"movimientos": movs, "pagina": pagina, "por_pagina": porPagina})
}

func (h *Handler) billeteraPanel(w http.ResponseWriter, r *http.Request) {
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	s, _ := auth.SesionDe(r.Context())
	pagina, porPagina := paginacion(r)
	saldos, movs, err := h.svc.BilleteraPanel(r.Context(), s, id, sucursalDeConsulta(r), pagina, porPagina)
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"saldos": saldos, "movimientos": movs, "pagina": pagina, "por_pagina": porPagina})
}

// reporte: ?desde=AAAA-MM-DD&hasta=AAAA-MM-DD; por defecto, el mes en curso.
func (h *Handler) reporte(w http.ResponseWriter, r *http.Request) {
	hoy := hoyColombia()
	desde, hasta := r.URL.Query().Get("desde"), r.URL.Query().Get("hasta")
	if desde == "" {
		desde = hoy[:8] + "01"
	}
	if hasta == "" {
		hasta = hoy
	}
	s, _ := auth.SesionDe(r.Context())
	rep, err := h.svc.Reporte(r.Context(), s, sucursalDeConsulta(r), desde, hasta)
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, rep)
}

type ajusteRequest struct {
	// Billetera de la sucursal a ajustar. Sin ella, la principal.
	SucursalID *int64 `json:"sucursal_id"`
	Monto      int64  `json:"monto"`
	Motivo     string `json:"motivo"`
}

func (h *Handler) ajustar(w http.ResponseWriter, r *http.Request) {
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var req ajusteRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	s, _ := auth.SesionDe(r.Context())
	if err := h.svc.Ajustar(r.Context(), s, id, req.SucursalID, req.Monto, req.Motivo, auth.MetaDe(r)); err != nil {
		h.responderError(w, r, err)
		return
	}
	saldos, movs, err := h.svc.BilleteraPanel(r.Context(), s, id, nil, 1, 30)
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"saldos": saldos, "movimientos": movs, "pagina": 1, "por_pagina": 30})
}

type reglaResponse struct {
	ID              int64          `json:"id"`
	ProveedorID     int64          `json:"proveedor_id"`
	ProveedorNombre string         `json:"proveedor_nombre"`
	SucursalID      int64          `json:"sucursal_id"`
	SucursalNombre  string         `json:"sucursal_nombre"`
	Nombre          string         `json:"nombre"`
	Alcance         db.AlcanceBono `json:"alcance"`
	ProductoID      *int64         `json:"producto_id"`
	ProductoNombre  *string        `json:"producto_nombre"`
	ProductoSKU     *string        `json:"producto_sku"`
	ProductoPrecio  *int64         `json:"producto_precio"`
	CategoriaID     *int64         `json:"categoria_id"`
	CategoriaNombre *string        `json:"categoria_nombre"`
	CantidadMinima  int32          `json:"cantidad_minima"`
	PorcentajeBP    int32          `json:"porcentaje_bp"`
	VigenteDesde    string         `json:"vigente_desde"`
	VigenteHasta    *string        `json:"vigente_hasta"`
	VenceDias       *int32         `json:"vence_dias"`
	Activa          bool           `json:"activa"`
	Vigente         bool           `json:"vigente"`
	CreadoEn        time.Time      `json:"creado_en"`
	ActualizadoEn   time.Time      `json:"actualizado_en"`
}

func respuesta(r Regla) reglaResponse { return reglaResponse(r) }

func (h *Handler) responderError(w http.ResponseWriter, r *http.Request, err error) {
	var sinSaldo *SaldoInsuficienteError
	if errors.As(err, &sinSaldo) {
		httpx.WriteError(w, http.StatusUnprocessableEntity, "saldo_insuficiente", sinSaldo.Error())
		return
	}
	if errors.Is(err, ErrSoloDistribuidora) {
		httpx.WriteError(w, http.StatusForbidden, "solo_distribuidora", "Solo la distribuidora administra sus bonos")
		return
	}
	h.auth.ResponderError(w, r, err)
}

func (h *Handler) listar(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var activa *bool
	switch r.URL.Query().Get("activa") {
	case "true":
		v := true
		activa = &v
	case "false":
		v := false
		activa = &v
	}
	reglas, err := h.svc.Listar(r.Context(), s, sucursalDeConsulta(r), activa)
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	res := make([]reglaResponse, len(reglas))
	for i, rg := range reglas {
		res[i] = respuesta(rg)
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) obtener(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	rg, err := h.svc.Obtener(r.Context(), s, id)
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, respuesta(rg))
}

type datosRequest struct {
	SucursalID     *int64         `json:"sucursal_id"` // solo al crear
	Nombre         string         `json:"nombre"`
	Alcance        db.AlcanceBono `json:"alcance"`
	ProductoID     *int64         `json:"producto_id"`
	CategoriaID    *int64         `json:"categoria_id"`
	CantidadMinima int32          `json:"cantidad_minima"`
	PorcentajeBP   int32          `json:"porcentaje_bp"`
	VigenteDesde   string         `json:"vigente_desde"`
	VigenteHasta   *string        `json:"vigente_hasta"`
	VenceDias      *int32         `json:"vence_dias"`
	Activa         *bool          `json:"activa"`
}

func (d datosRequest) datos() Datos {
	activa := true
	if d.Activa != nil {
		activa = *d.Activa
	}
	desde := d.VigenteDesde
	if desde == "" {
		desde = hoyColombia()
	}
	// Solo un campo según el alcance; los demás se ignoran.
	prod, cat := d.ProductoID, d.CategoriaID
	switch d.Alcance {
	case db.AlcanceBonoProducto:
		cat = nil
	case db.AlcanceBonoCategoria:
		prod = nil
	default:
		prod, cat = nil, nil
	}
	return Datos{
		SucursalID: d.SucursalID, Nombre: d.Nombre, Alcance: d.Alcance, ProductoID: prod, CategoriaID: cat, CantidadMinima: d.CantidadMinima,
		PorcentajeBP: d.PorcentajeBP, VigenteDesde: desde, VigenteHasta: d.VigenteHasta, VenceDias: d.VenceDias, Activa: activa,
	}
}

func (h *Handler) crear(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var req datosRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	rg, err := h.svc.Crear(r.Context(), s, req.datos(), auth.MetaDe(r))
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, respuesta(rg))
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
	rg, err := h.svc.Editar(r.Context(), s, id, req.datos(), auth.MetaDe(r))
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, respuesta(rg))
}

// hoyColombia es la fecha de hoy en Bogotá, sin importar la zona del servidor.
func hoyColombia() string {
	if zona, err := time.LoadLocation("America/Bogota"); err == nil {
		return time.Now().In(zona).Format(formatoFecha)
	}
	return time.Now().UTC().Add(-5 * time.Hour).Format(formatoFecha) // Colombia no tiene horario de verano
}

func idDeRuta(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "id inválido")
		return 0, false
	}
	return id, true
}

// sucursalDeConsulta lee ?sucursal= (la elegida en el selector del panel).
func sucursalDeConsulta(r *http.Request) *int64 {
	if v, err := strconv.ParseInt(r.URL.Query().Get("sucursal"), 10, 64); err == nil && v > 0 {
		return &v
	}
	return nil
}
