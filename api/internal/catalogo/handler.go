package catalogo

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"

	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/httpx"
)

const (
	porPaginaDefecto = 24
	porPaginaMaximo  = 60
	// Una página de la tienda nunca pide más precios que esto de una vez.
	preciosMaximo = 100
)

type Handler struct {
	svc  *Service
	auth *auth.Handler
}

func NuevoHandler(svc *Service, authHandler *auth.Handler) *Handler {
	return &Handler{svc: svc, auth: authHandler}
}

// Routes se monta en /catalogo. Todo es público.
func (h *Handler) Routes(r chi.Router) {
	r.Get("/productos", h.listar)
	r.Get("/productos/{proveedor}/{producto}", h.obtener)
	r.Get("/proveedores/{slug}", h.proveedor)
	// Depende de la sesión: es lo único que la tienda NO debe cachear.
	r.Get("/precios", h.precios)
}

type referenciaResponse struct {
	Slug   string `json:"slug"`
	Nombre string `json:"nombre"`
}

type proveedorResponse struct {
	Slug   string `json:"slug"`
	Nombre string `json:"nombre"`
	Ciudad string `json:"ciudad"`
}

type precioResponse struct {
	Estado      EstadoPrecio `json:"estado"`
	Valor       *int64       `json:"valor"`
	IvaPct      int16        `json:"iva_pct"`
	ValorConIva *int64       `json:"valor_con_iva"`
}

type productoResponse struct {
	ID          int64               `json:"id"`
	Slug        string              `json:"slug"`
	Nombre      string              `json:"nombre"`
	SKU         string              `json:"sku"`
	Marca       *string             `json:"marca"`
	UnidadVenta string              `json:"unidad_venta"`
	Categoria   *referenciaResponse `json:"categoria"`
	Proveedor   proveedorResponse   `json:"proveedor"`
	Precio      precioResponse      `json:"precio"`
}

type fichaResponse struct {
	productoResponse
	Descripcion *string `json:"descripcion"`
}

type paginaResponse struct {
	Items     []productoResponse `json:"items"`
	Total     int64              `json:"total"`
	Pagina    int32              `json:"pagina"`
	PorPagina int32              `json:"por_pagina"`
}

func respuesta(p Producto) productoResponse {
	res := productoResponse{
		ID: p.ID, Slug: p.Slug, Nombre: p.Nombre, SKU: p.SKU, Marca: p.Marca, UnidadVenta: p.UnidadVenta,
		Proveedor: proveedorResponse(p.Proveedor),
		Precio:    precioResponse(p.Precio),
	}
	if p.Categoria != nil {
		res.Categoria = &referenciaResponse{Slug: p.Categoria.Slug, Nombre: p.Categoria.Nombre}
	}
	return res
}

func (h *Handler) listar(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	orden := Orden(q.Get("orden"))
	switch orden {
	case "", OrdenRelevancia, OrdenRecientes, OrdenNombre:
	default:
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "orden debe ser relevancia, recientes o nombre")
		return
	}
	pagina := entero(q.Get("pagina"), 1, 1, 1<<20)
	porPagina := entero(q.Get("por_pagina"), porPaginaDefecto, 1, porPaginaMaximo)

	ps, total, err := h.svc.Listar(r.Context(), Filtro{
		Busqueda: q.Get("q"), CategoriaSlug: q.Get("categoria"), ProveedorSlug: q.Get("proveedor"),
		Orden: orden, Limite: porPagina, Desde: (pagina - 1) * porPagina,
	})
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	items := make([]productoResponse, len(ps))
	for i, p := range ps {
		items[i] = respuesta(p)
	}
	httpx.WriteJSON(w, http.StatusOK, paginaResponse{Items: items, Total: total, Pagina: pagina, PorPagina: porPagina})
}

func (h *Handler) obtener(w http.ResponseWriter, r *http.Request) {
	p, err := h.svc.Obtener(r.Context(), chi.URLParam(r, "proveedor"), chi.URLParam(r, "producto"))
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, fichaResponse{productoResponse: respuesta(p), Descripcion: p.Descripcion})
}

func (h *Handler) proveedor(w http.ResponseWriter, r *http.Request) {
	p, err := h.svc.Proveedor(r.Context(), chi.URLParam(r, "slug"))
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, proveedorResponse(p))
}

type precioItemResponse struct {
	ID int64 `json:"id"`
	precioResponse
}

// precios recibe ?ids=1,2,3 y responde el precio de cada producto según la
// sesión de quien pregunta. Los que no existen o no están visibles se omiten.
func (h *Handler) precios(w http.ResponseWriter, r *http.Request) {
	var ids []int64
	vistos := map[int64]bool{}
	for v := range strings.SplitSeq(r.URL.Query().Get("ids"), ",") {
		v = strings.TrimSpace(v)
		if v == "" {
			continue
		}
		id, err := strconv.ParseInt(v, 10, 64)
		if err != nil || id <= 0 {
			httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "ids debe ser una lista de números separados por coma")
			return
		}
		if !vistos[id] {
			vistos[id] = true
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		httpx.WriteJSON(w, http.StatusOK, []precioItemResponse{})
		return
	}
	if len(ids) > preciosMaximo {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "máximo 100 productos por consulta")
		return
	}

	_, conSesion := auth.SesionDe(r.Context())
	precios, err := h.svc.Precios(r.Context(), ids, conSesion)
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	res := make([]precioItemResponse, 0, len(precios))
	for _, id := range ids { // en el mismo orden en que se pidieron
		if p, ok := precios[id]; ok {
			res = append(res, precioItemResponse{ID: id, precioResponse: precioResponse(p)})
		}
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func entero(v string, defecto, minimo, maximo int32) int32 {
	n, err := strconv.ParseInt(v, 10, 32)
	if err != nil {
		return defecto
	}
	return min(max(int32(n), minimo), maximo)
}
