package productos

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/httpx"
)

const (
	porPaginaDefecto = 50
	porPaginaMaximo  = 200
)

type Handler struct {
	svc  *Service
	auth *auth.Handler
}

func NuevoHandler(svc *Service, authHandler *auth.Handler) *Handler {
	return &Handler{svc: svc, auth: authHandler}
}

// Routes se monta en /productos.
func (h *Handler) Routes(r chi.Router) {
	// Ver el catálogo (un perfil puede tener solo "ver").
	r.Group(func(r chi.Router) {
		r.Use(h.auth.RequerirAlgunPermiso(auth.PermProductosVer, auth.PermProductosEditar))
		r.Get("/", h.listar)
		r.Get("/{id}", h.obtener)
	})
	r.Group(func(r chi.Router) {
		r.Use(h.auth.RequerirPermiso(auth.PermProductosEditar))
		r.Post("/", h.crear)
		r.Post("/importar", h.importar)
		r.Put("/{id}", h.editar)
		r.Post("/{id}/imagenes", h.subirImagen)
		r.Delete("/{id}/imagenes/{imagen_id}", h.quitarImagen)

		r.With(h.auth.RequerirPermiso(auth.PermProductosBloquear)).Post("/{id}/bloquear", h.bloquear)
		r.With(h.auth.RequerirPermiso(auth.PermProductosBloquear)).Post("/{id}/desbloquear", h.desbloquear)
	})
}

// ---------------------------------------------------------------------------
// Respuestas
// ---------------------------------------------------------------------------

type productoResponse struct {
	ID              int64      `json:"id"`
	ProveedorID     int64      `json:"proveedor_id"`
	ProveedorNombre string     `json:"proveedor_nombre"`
	SucursalID      int64      `json:"sucursal_id"`
	SucursalNombre  string     `json:"sucursal_nombre"`
	CategoriaID     *int64     `json:"categoria_id"`
	CategoriaNombre *string    `json:"categoria_nombre"`
	SKU             string     `json:"sku"`
	Nombre          string     `json:"nombre"`
	Slug            string     `json:"slug,omitempty"`
	Descripcion     *string    `json:"descripcion"`
	Marca           *string    `json:"marca"`
	UnidadVenta     string     `json:"unidad_venta"`
	UnidadDian      string     `json:"unidad_dian"`
	Precio          *int64     `json:"precio"`
	IvaPct          int16      `json:"iva_pct"`
	Stock           int32      `json:"stock"`
	StockMinimo     int32      `json:"stock_minimo"`
	CostoPromedio   *int64     `json:"costo_promedio"`
	Activo          bool       `json:"activo"`
	Estado          Estado     `json:"estado"`
	BloqueadoEn     *time.Time `json:"bloqueado_en"`
	MotivoBloqueo   *string    `json:"motivo_bloqueo"`
	CreadoEn        *time.Time `json:"creado_en,omitempty"`
	ActualizadoEn   time.Time  `json:"actualizado_en"`
	Imagenes        []Imagen   `json:"imagenes"`
}

func respuesta(p Producto) productoResponse {
	if p.Imagenes == nil {
		p.Imagenes = []Imagen{}
	}
	return productoResponse(p)
}

type paginaResponse struct {
	Items     []productoResponse `json:"items"`
	Total     int64              `json:"total"`
	Pagina    int32              `json:"pagina"`
	PorPagina int32              `json:"por_pagina"`
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

func (h *Handler) listar(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	f := Filtro{Busqueda: q.Get("q"), Stock: q.Get("stock"), Orden: q.Get("orden")}

	if v := q.Get("estado"); v != "" {
		e := Estado(v)
		if e != EstadoActivo && e != EstadoInactivo && e != EstadoBloqueado {
			httpx.WriteValidacion(w, "estado", "Estado inválido")
			return
		}
		f.Estado = &e
	}
	for _, p := range []struct {
		nombre string
		dst    **int64
	}{{"proveedor_id", &f.ProveedorID}, {"categoria_id", &f.CategoriaID}, {"sucursal", &f.SucursalID}} {
		if v := q.Get(p.nombre); v != "" {
			id, err := strconv.ParseInt(v, 10, 64)
			if err != nil || id <= 0 {
				httpx.WriteValidacion(w, p.nombre, "Valor inválido")
				return
			}
			*p.dst = &id
		}
	}

	pagina := entero(q.Get("pagina"), 1, 1, 1<<20)
	porPagina := entero(q.Get("por_pagina"), porPaginaDefecto, 1, porPaginaMaximo)
	f.Limite, f.Desde = porPagina, (pagina-1)*porPagina

	s, _ := auth.SesionDe(r.Context())
	productos, total, err := h.svc.Listar(r.Context(), s, f)
	if err != nil {
		h.error(w, r, err)
		return
	}
	items := make([]productoResponse, len(productos))
	for i, p := range productos {
		items[i] = respuesta(p)
	}
	httpx.WriteJSON(w, http.StatusOK, paginaResponse{Items: items, Total: total, Pagina: pagina, PorPagina: porPagina})
}

func (h *Handler) obtener(w http.ResponseWriter, r *http.Request) {
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	s, _ := auth.SesionDe(r.Context())
	p, err := h.svc.Obtener(r.Context(), s, id)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, respuesta(p))
}

type datosRequest struct {
	Nombre      string `json:"nombre"`
	SKU         string `json:"sku"`
	Descripcion string `json:"descripcion"`
	Marca       string `json:"marca"`
	UnidadVenta string `json:"unidad_venta"`
	UnidadDian  string `json:"unidad_dian"`
	CategoriaID *int64 `json:"categoria_id"`
	Precio      *int64 `json:"precio"`
	IvaPct      int16  `json:"iva_pct"`
	Activo      bool   `json:"activo"`
}

type crearRequest struct {
	datosRequest
	StockInicial int32 `json:"stock_inicial"`
	// Sucursal donde se crea. Sin ella, la principal.
	SucursalID *int64 `json:"sucursal_id"`
}

func (h *Handler) crear(w http.ResponseWriter, r *http.Request) {
	var req crearRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	s, _ := auth.SesionDe(r.Context())
	p, err := h.svc.Crear(r.Context(), s, req.SucursalID, Datos(req.datosRequest), req.StockInicial, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, respuesta(p))
}

func (h *Handler) editar(w http.ResponseWriter, r *http.Request) {
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var req datosRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	s, _ := auth.SesionDe(r.Context())
	p, err := h.svc.Editar(r.Context(), s, id, Datos(req), auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, respuesta(p))
}

type bloquearRequest struct {
	Motivo string `json:"motivo"`
}

func (h *Handler) bloquear(w http.ResponseWriter, r *http.Request) {
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var req bloquearRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	s, _ := auth.SesionDe(r.Context())
	p, err := h.svc.Bloquear(r.Context(), s, id, req.Motivo, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, respuesta(p))
}

func (h *Handler) importar(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseMultipartForm(2 << 20); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "Sube un archivo CSV")
		return
	}
	f, _, err := r.FormFile("csv")
	if err != nil {
		httpx.WriteValidacion(w, "csv", "Sube un archivo CSV")
		return
	}
	defer f.Close()
	// La sucursal va como campo del formulario (la elegida en el panel); sin ella, la principal.
	var sucursalID *int64
	if v, err := strconv.ParseInt(r.FormValue("sucursal_id"), 10, 64); err == nil && v > 0 {
		sucursalID = &v
	}
	s, _ := auth.SesionDe(r.Context())
	res, err := h.svc.ImportarCSV(r.Context(), s, sucursalID, f)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) subirImagen(w http.ResponseWriter, r *http.Request) {
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 6<<20)
	if err := r.ParseMultipartForm(6 << 20); err != nil {
		httpx.WriteValidacion(w, "foto", "Sube una foto de hasta 5 MB")
		return
	}
	f, _, err := r.FormFile("foto")
	if err != nil {
		httpx.WriteValidacion(w, "foto", "Sube una foto JPEG, PNG o WebP")
		return
	}
	defer f.Close()
	s, _ := auth.SesionDe(r.Context())
	img, err := h.svc.AgregarImagen(r.Context(), s, id, f)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, img)
}

func (h *Handler) quitarImagen(w http.ResponseWriter, r *http.Request) {
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	imagenID, err := strconv.ParseInt(chi.URLParam(r, "imagen_id"), 10, 64)
	if err != nil || imagenID <= 0 {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "id inválido")
		return
	}
	s, _ := auth.SesionDe(r.Context())
	if err := h.svc.QuitarImagen(r.Context(), s, id, imagenID); err != nil {
		h.error(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) desbloquear(w http.ResponseWriter, r *http.Request) {
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	s, _ := auth.SesionDe(r.Context())
	p, err := h.svc.Desbloquear(r.Context(), s, id, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, respuesta(p))
}

// ---------------------------------------------------------------------------
// Ayudas
// ---------------------------------------------------------------------------

func (h *Handler) error(w http.ResponseWriter, r *http.Request, err error) {
	if errors.Is(err, ErrSoloProveedores) {
		httpx.WriteError(w, http.StatusForbidden, "solo_proveedores", "Los productos los crea y edita cada distribuidora desde su panel")
		return
	}
	h.auth.ResponderError(w, r, err)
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
