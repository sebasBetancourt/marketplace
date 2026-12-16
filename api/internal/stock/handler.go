package stock

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/httpx"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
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

func (h *Handler) Routes(r chi.Router) {
	r.Use(h.auth.RequerirAlgunPermiso(auth.PermStockVer, auth.PermStockAjustar))

	r.Get("/", h.inventario)
	r.Get("/movimientos", h.movimientos)
	r.Get("/productos/{id}/movimientos", h.movimientosProducto)
	r.Get("/pedidos/{subpedido}/propuesta", h.propuesta)

	r.Group(func(r chi.Router) {
		r.Use(h.auth.RequerirPermiso(auth.PermStockAjustar))
		r.Post("/movimientos", h.registrar)
		r.Post("/movimientos/lote", h.lote)
		r.Put("/productos/{id}/minimo", h.minimo)
		r.Post("/importar", h.importar)
	})
}

type filaResponse struct {
	ID              int64  `json:"id"`
	ProveedorID     int64  `json:"proveedor_id"`
	ProveedorNombre string `json:"proveedor_nombre"`
	SucursalID      int64  `json:"sucursal_id"`
	SucursalNombre  string `json:"sucursal_nombre"`
	SKU             string `json:"sku"`
	Nombre          string `json:"nombre"`
	UnidadVenta     string `json:"unidad_venta"`
	Stock           int32  `json:"stock"`
	StockMinimo     int32  `json:"stock_minimo"`
	CostoPromedio   *int64 `json:"costo_promedio"`
	Valor           int64  `json:"valor"`
	Estado          Estado `json:"estado"`
}

type resumenResponse struct {
	Productos int64 `json:"productos"`
	Bajos     int64 `json:"bajos"`
	Agotados  int64 `json:"agotados"`
	Valor     int64 `json:"valor"`
}

type inventarioResponse struct {
	Resumen   resumenResponse `json:"resumen"`
	Items     []filaResponse  `json:"items"`
	Total     int64           `json:"total"`
	Pagina    int32           `json:"pagina"`
	PorPagina int32           `json:"por_pagina"`
}

type movimientoResponse struct {
	ID              int64                    `json:"id"`
	ProductoID      int64                    `json:"producto_id"`
	SKU             string                   `json:"sku"`
	ProductoNombre  string                   `json:"producto_nombre"`
	ProveedorID     int64                    `json:"proveedor_id"`
	ProveedorNombre string                   `json:"proveedor_nombre"`
	SucursalNombre  string                   `json:"sucursal_nombre"`
	Cantidad        int32                    `json:"cantidad"`
	Motivo          db.MotivoMovimientoStock `json:"motivo"`
	SubpedidoID     *int64                   `json:"subpedido_id"`
	CostoUnitario   *int64                   `json:"costo_unitario"`
	StockResultante int32                    `json:"stock_resultante"`
	Nota            *string                  `json:"nota"`
	CreadoEn        time.Time                `json:"creado_en"`
	UsuarioNombre   string                   `json:"usuario_nombre"`
}

func (h *Handler) inventario(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	f := FiltroInventario{Busqueda: q.Get("q")}
	if v := q.Get("estado"); v != "" {
		e := Estado(v)
		if e != EstadoAgotado && e != EstadoBajo && e != EstadoOK {
			httpx.WriteValidacion(w, "estado", "Estado inválido")
			return
		}
		f.Estado = &e
	}
	if v := q.Get("proveedor_id"); v != "" {
		id, err := strconv.ParseInt(v, 10, 64)
		if err != nil || id <= 0 {
			httpx.WriteValidacion(w, "proveedor_id", "Distribuidora inválida")
			return
		}
		f.ProveedorID = &id
	}
	f.SucursalID = sucursalDeConsulta(r)
	pagina := entero(q.Get("pagina"), 1, 1, 1<<20)
	porPagina := entero(q.Get("por_pagina"), porPaginaDefecto, 1, porPaginaMaximo)
	f.Limite, f.Desde = porPagina, (pagina-1)*porPagina

	s, _ := auth.SesionDe(r.Context())
	items, total, resumen, err := h.svc.Listar(r.Context(), s, f)
	if err != nil {
		h.error(w, r, err)
		return
	}
	res := make([]filaResponse, len(items))
	for i, x := range items {
		res[i] = filaResponse(x)
	}
	httpx.WriteJSON(w, http.StatusOK, inventarioResponse{
		Resumen: resumenResponse(resumen), Items: res, Total: total, Pagina: pagina, PorPagina: porPagina,
	})
}

func (h *Handler) movimientos(w http.ResponseWriter, r *http.Request) {
	h.listarMovimientos(w, r, nil)
}

func (h *Handler) movimientosProducto(w http.ResponseWriter, r *http.Request) {
	id, ok := idDeRuta(w, r, "id")
	if !ok {
		return
	}
	h.listarMovimientos(w, r, &id)
}

func (h *Handler) listarMovimientos(w http.ResponseWriter, r *http.Request, productoID *int64) {
	q := r.URL.Query()
	f := FiltroMovimientos{ProductoID: productoID, SucursalID: sucursalDeConsulta(r)}
	if v := q.Get("producto_id"); v != "" && productoID == nil {
		id, err := strconv.ParseInt(v, 10, 64)
		if err != nil || id <= 0 {
			httpx.WriteValidacion(w, "producto_id", "Producto inválido")
			return
		}
		f.ProductoID = &id
	}
	if v := q.Get("motivo"); v != "" {
		m := db.MotivoMovimientoStock(v)
		if !m.Valid() {
			httpx.WriteValidacion(w, "motivo", "Motivo inválido")
			return
		}
		f.Motivo = &m
	}
	if v := q.Get("desde"); v != "" {
		t, err := time.Parse(time.RFC3339, v)
		if err != nil {
			t, err = time.Parse("2006-01-02", v)
		}
		if err != nil {
			httpx.WriteValidacion(w, "desde", "Fecha inválida")
			return
		}
		f.Desde = &t
	}
	if v := q.Get("hasta"); v != "" {
		t, err := time.Parse(time.RFC3339, v)
		if err != nil {
			t, err = time.Parse("2006-01-02", v)
			if err == nil {
				t = t.Add(24 * time.Hour)
			}
		}
		if err != nil {
			httpx.WriteValidacion(w, "hasta", "Fecha inválida")
			return
		}
		f.Hasta = &t
	}
	pagina := entero(q.Get("pagina"), 1, 1, 1<<20)
	porPagina := entero(q.Get("por_pagina"), porPaginaDefecto, 1, porPaginaMaximo)
	f.Limite, f.DesdeOff = porPagina, (pagina-1)*porPagina

	s, _ := auth.SesionDe(r.Context())
	items, total, err := h.svc.ListarMovimientos(r.Context(), s, f)
	if err != nil {
		h.error(w, r, err)
		return
	}
	res := make([]movimientoResponse, len(items))
	for i, x := range items {
		res[i] = movimientoResponse(x)
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"items": res, "total": total, "pagina": pagina, "por_pagina": porPagina,
	})
}

type registrarRequest struct {
	ProductoID  int64  `json:"producto_id"`
	Tipo        Tipo   `json:"tipo"`
	Cantidad    int32  `json:"cantidad"`
	Costo       *int64 `json:"costo_unitario"`
	Nota        string `json:"nota"`
	SubpedidoID *int64 `json:"subpedido_id"`
}

func (h *Handler) registrar(w http.ResponseWriter, r *http.Request) {
	var req registrarRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	s, _ := auth.SesionDe(r.Context())
	mov, err := h.svc.Registrar(r.Context(), s, Entrada(req), auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, movimientoResponse(mov))
}

type loteRequest struct {
	SubpedidoID *int64             `json:"subpedido_id"`
	Items       []registrarRequest `json:"items"`
}

func (h *Handler) lote(w http.ResponseWriter, r *http.Request) {
	var req loteRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	items := make([]Entrada, len(req.Items))
	for i, x := range req.Items {
		items[i] = Entrada(x)
		if items[i].SubpedidoID == nil {
			items[i].SubpedidoID = req.SubpedidoID
		}
		if items[i].Tipo == "" {
			items[i].Tipo = TipoSalidaPedido
		}
	}
	s, _ := auth.SesionDe(r.Context())
	out, err := h.svc.RegistrarLote(r.Context(), s, items, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	res := make([]movimientoResponse, len(out))
	for i, x := range out {
		res[i] = movimientoResponse(x)
	}
	httpx.WriteJSON(w, http.StatusCreated, map[string]any{"items": res})
}

func (h *Handler) propuesta(w http.ResponseWriter, r *http.Request) {
	id, ok := idDeRuta(w, r, "subpedido")
	if !ok {
		return
	}
	s, _ := auth.SesionDe(r.Context())
	p, err := h.svc.PropuestaDePedido(r.Context(), s, id)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, p)
}

type minimoRequest struct {
	StockMinimo int32 `json:"stock_minimo"`
}

func (h *Handler) minimo(w http.ResponseWriter, r *http.Request) {
	id, ok := idDeRuta(w, r, "id")
	if !ok {
		return
	}
	var req minimoRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	s, _ := auth.SesionDe(r.Context())
	if err := h.svc.FijarMinimo(r.Context(), s, id, req.StockMinimo); err != nil {
		h.error(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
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
	aplicar := r.URL.Query().Get("aplicar") == "true"
	s, _ := auth.SesionDe(r.Context())
	var sucursalID *int64
	if v, err := strconv.ParseInt(r.FormValue("sucursal_id"), 10, 64); err == nil && v > 0 {
		sucursalID = &v
	}
	res, err := h.svc.Importar(r.Context(), s, sucursalID, f, aplicar, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) error(w http.ResponseWriter, r *http.Request, err error) {
	var insuf ErrStockInsuficiente
	switch {
	case errors.As(err, &insuf):
		httpx.WriteError(w, http.StatusUnprocessableEntity, "stock_insuficiente", insuf.Error())
	case errors.Is(err, ErrSoloProveedor):
		httpx.WriteError(w, http.StatusForbidden, "sin_permiso", "Solo la distribuidora registra movimientos")
	case errors.Is(err, ErrYaRegistrado):
		httpx.WriteError(w, http.StatusConflict, "ya_registrado", "Ya se registró la salida de este pedido")
	default:
		if v, ok := validacion.Como(err); ok {
			httpx.WriteValidacion(w, v.Campo, v.Mensaje)
			return
		}
		h.auth.ResponderError(w, r, err)
	}
}

func idDeRuta(w http.ResponseWriter, r *http.Request, nombre string) (int64, bool) {
	id, err := strconv.ParseInt(chi.URLParam(r, nombre), 10, 64)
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

// sucursalDeConsulta lee ?sucursal= (la elegida en el selector del panel).
func sucursalDeConsulta(r *http.Request) *int64 {
	if v, err := strconv.ParseInt(r.URL.Query().Get("sucursal"), 10, 64); err == nil && v > 0 {
		return &v
	}
	return nil
}
