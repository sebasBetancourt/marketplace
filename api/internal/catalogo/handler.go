package catalogo

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"

	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/bonos"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/httpx"
)

const (
	porPaginaDefecto = 24
	porPaginaMaximo  = 60
	// Una página de la tienda nunca pide más productos que esto de una vez.
	idsMaximo = 100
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
	r.Get("/items", h.items)
	r.Get("/con-bono", h.conBono)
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

type ProductoResponse struct {
	ID          int64               `json:"id"`
	Slug        string              `json:"slug"`
	Nombre      string              `json:"nombre"`
	SKU         string              `json:"sku"`
	Marca       *string             `json:"marca"`
	UnidadVenta string              `json:"unidad_venta"`
	Categoria   *referenciaResponse `json:"categoria"`
	Proveedor   proveedorResponse   `json:"proveedor"`
	Precio      precioResponse      `json:"precio"`
	ImagenURL   *string             `json:"imagen_url"`
	Bono        []bonos.Escalon     `json:"bono"`
}

type fichaResponse struct {
	ProductoResponse
	Descripcion *string  `json:"descripcion"`
	Imagenes    []string `json:"imagenes"`
}

type paginaResponse struct {
	Items     []ProductoResponse `json:"items"`
	Total     int64              `json:"total"`
	Pagina    int32              `json:"pagina"`
	PorPagina int32              `json:"por_pagina"`
}

// Respuesta es la forma pública de un producto (la usa también el carrito).
func Respuesta(p Producto) ProductoResponse {
	res := ProductoResponse{
		ID: p.ID, Slug: p.Slug, Nombre: p.Nombre, SKU: p.SKU, Marca: p.Marca, UnidadVenta: p.UnidadVenta,
		Proveedor: proveedorResponse(p.Proveedor),
		Precio:    precioResponse(p.Precio),
		ImagenURL: p.ImagenURL,
		Bono:      p.Bono,
	}
	if res.Bono == nil {
		res.Bono = []bonos.Escalon{}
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
	items := make([]ProductoResponse, len(ps))
	for i, p := range ps {
		items[i] = Respuesta(p)
	}
	httpx.WriteJSON(w, http.StatusOK, paginaResponse{Items: items, Total: total, Pagina: pagina, PorPagina: porPagina})
}

func (h *Handler) obtener(w http.ResponseWriter, r *http.Request) {
	p, err := h.svc.Obtener(r.Context(), chi.URLParam(r, "proveedor"), chi.URLParam(r, "producto"))
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	imgs := p.Imagenes
	if imgs == nil {
		imgs = []string{}
	}
	httpx.WriteJSON(w, http.StatusOK, fichaResponse{ProductoResponse: Respuesta(p), Descripcion: p.Descripcion, Imagenes: imgs})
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
	ids, ok := idsDeConsulta(w, r)
	if !ok {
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

// items recibe ?ids=1,2,3 y responde esos productos con el precio según la
// sesión (para pintar el carrito guardado en el navegador). No se cachea.
func (h *Handler) items(w http.ResponseWriter, r *http.Request) {
	ids, ok := idsDeConsulta(w, r)
	if !ok {
		return
	}
	_, conSesion := auth.SesionDe(r.Context())
	ps, err := h.svc.Items(r.Context(), ids, conSesion)
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	res := make([]ProductoResponse, len(ps))
	for i, p := range ps {
		res[i] = Respuesta(p)
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

// conBono: productos con bono vigente para la portada (?limite=, máximo 24).
func (h *Handler) conBono(w http.ResponseWriter, r *http.Request) {
	ps, err := h.svc.ConBono(r.Context(), entero(r.URL.Query().Get("limite"), 12, 1, 24))
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	res := make([]ProductoResponse, len(ps))
	for i, p := range ps {
		res[i] = Respuesta(p)
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

// idsDeConsulta lee ?ids=1,2,3 sin repetidos y con un máximo. Si falta o está
// vacío, devuelve una lista vacía.
func idsDeConsulta(w http.ResponseWriter, r *http.Request) ([]int64, bool) {
	ids := []int64{}
	vistos := map[int64]bool{}
	for v := range strings.SplitSeq(r.URL.Query().Get("ids"), ",") {
		v = strings.TrimSpace(v)
		if v == "" {
			continue
		}
		id, err := strconv.ParseInt(v, 10, 64)
		if err != nil || id <= 0 {
			httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "ids debe ser una lista de números separados por coma")
			return nil, false
		}
		if !vistos[id] {
			vistos[id] = true
			ids = append(ids, id)
		}
	}
	if len(ids) > idsMaximo {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "máximo 100 productos por consulta")
		return nil, false
	}
	return ids, true
}
