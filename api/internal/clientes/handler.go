package clientes

import (
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"

	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/httpx"
)

const (
	porPaginaDefecto = 50
	porPaginaMaximo  = 100
)

type Handler struct {
	svc  *Service
	auth *auth.Handler
}

func NuevoHandler(svc *Service, authHandler *auth.Handler) *Handler {
	return &Handler{svc: svc, auth: authHandler}
}

// Routes se monta en /clientes.
func (h *Handler) Routes(r chi.Router) {
	r.Group(func(r chi.Router) {
		r.Use(h.auth.RequerirPermiso(auth.PermClientesVer))
		r.Get("/", h.listar)
		r.Get("/{id}", h.obtener)
	})
	r.Group(func(r chi.Router) {
		r.Use(h.auth.RequerirPermiso(auth.PermClientesAdministrar))
		r.Post("/", h.crear)
		r.Put("/{id}", h.editar)
	})
}

type paginaResponse struct {
	Items     []Cliente `json:"items"`
	Total     int64     `json:"total"`
	Pagina    int32     `json:"pagina"`
	PorPagina int32     `json:"por_pagina"`
}

func (h *Handler) listar(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	q := r.URL.Query()
	f := Filtro{Busqueda: q.Get("q"), SucursalID: sucursalDeConsulta(r)}
	if v := q.Get("origen"); v != "" {
		o := db.OrigenCliente(v)
		if !o.Valid() {
			httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "origen debe ser pedido o manual")
			return
		}
		f.Origen = &o
	}
	pagina := entero(q.Get("pagina"), 1, 1, 1<<20)
	porPagina := entero(q.Get("por_pagina"), porPaginaDefecto, 1, porPaginaMaximo)
	f.Limite, f.Desde = porPagina, (pagina-1)*porPagina
	items, total, err := h.svc.Listar(r.Context(), s, f)
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, paginaResponse{Items: items, Total: total, Pagina: pagina, PorPagina: porPagina})
}

func (h *Handler) obtener(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	c, err := h.svc.Obtener(r.Context(), s, id)
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, c)
}

type datosRequest struct {
	RazonSocial string `json:"razon_social"`
	NIT         string `json:"nit"`
	Ciudad      string `json:"ciudad"`
	Direccion   string `json:"direccion"`
	Telefono    string `json:"telefono"`
	Email       string `json:"email"`
}

func (d datosRequest) datos() Datos {
	return Datos{RazonSocial: d.RazonSocial, NIT: d.NIT, Ciudad: d.Ciudad, Direccion: d.Direccion, Telefono: d.Telefono, Email: d.Email}
}

type crearRequest struct {
	datosRequest
	Autorizado bool   `json:"autorizado"`
	SucursalID *int64 `json:"sucursal_id"`
	Cuenta     *struct {
		Nombre           string `json:"nombre"`
		Email            string `json:"email"`
		Celular          string `json:"celular"`
		PasswordTemporal string `json:"password_temporal"`
	} `json:"cuenta"`
}

func (h *Handler) crear(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var req crearRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	in := Nuevo{Datos: req.datos(), Autorizado: req.Autorizado, SucursalID: req.SucursalID}
	if req.Cuenta != nil {
		in.Cuenta = &Cuenta{
			Nombre: req.Cuenta.Nombre, Email: req.Cuenta.Email, Celular: req.Cuenta.Celular,
			PasswordTemporal: req.Cuenta.PasswordTemporal,
		}
	}
	res, err := h.svc.Crear(r.Context(), s, in, auth.MetaDe(r))
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	status := http.StatusCreated
	if res.Vinculado {
		status = http.StatusOK
	}
	httpx.WriteJSON(w, status, res)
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
	c, err := h.svc.Editar(r.Context(), s, id, req.datos(), auth.MetaDe(r))
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, c)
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

// sucursalDeConsulta lee ?sucursal= (la elegida en el selector del panel).
func sucursalDeConsulta(r *http.Request) *int64 {
	if v, err := strconv.ParseInt(r.URL.Query().Get("sucursal"), 10, 64); err == nil && v > 0 {
		return &v
	}
	return nil
}
