package bonos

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
	})
}

type reglaResponse struct {
	ID              int64          `json:"id"`
	ProveedorID     int64          `json:"proveedor_id"`
	ProveedorNombre string         `json:"proveedor_nombre"`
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
	if errors.Is(err, ErrSoloDistribuidora) {
		httpx.WriteError(w, http.StatusForbidden, "solo_distribuidora", "Solo la distribuidora crea y edita sus reglas de bono")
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
	reglas, err := h.svc.Listar(r.Context(), s, activa)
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
		Nombre: d.Nombre, Alcance: d.Alcance, ProductoID: prod, CategoriaID: cat, CantidadMinima: d.CantidadMinima,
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
