package clientes

import (
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"

	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/httpx"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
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
		r.Put("/{id}/fiscal", h.editarFiscal)
		r.Post("/{id}/invitacion", h.invitar)
		r.Post("/importar", h.importar)
	})
	// Condiciones comerciales y bloqueo: del módulo Cartera (docs/plan-fase3-cartera.md, D10).
	r.Group(func(r chi.Router) {
		r.Use(h.auth.RequerirPermiso(auth.PermCarteraGestionar))
		r.Put("/{id}/condiciones", h.editarCondiciones)
		r.Post("/{id}/bloqueo", h.cambiarBloqueo)
	})
}

// RoutesMunicipios se monta en /municipios (público: los usa también el
// registro de la tienda).
func (h *Handler) RoutesMunicipios(r chi.Router) {
	r.Get("/", h.municipios)
}

func (h *Handler) municipios(w http.ResponseWriter, r *http.Request) {
	items, err := h.svc.BuscarMunicipios(r.Context(), r.URL.Query().Get("q"))
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	// La DIVIPOLA casi no cambia y no tiene datos personales.
	w.Header().Set("Cache-Control", "public, max-age=86400")
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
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
	f.Credito = q.Get("credito") == "true"
	f.Bloqueado = q.Get("bloqueado") == "true"
	switch q.Get("fiscal") {
	case "":
	case "incompleto":
		f.FiscalIncompleto = true
	default:
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "fiscal solo admite incompleto")
		return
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

func (h *Handler) editarFiscal(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var req DatosFiscales
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	c, err := h.svc.EditarFiscal(r.Context(), s, id, req, auth.MetaDe(r))
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, c)
}

func (h *Handler) editarCondiciones(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var req DatosCondiciones
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	c, err := h.svc.EditarCondiciones(r.Context(), s, id, req, auth.MetaDe(r))
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, c)
}

func (h *Handler) cambiarBloqueo(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var req DatosBloqueo
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	c, err := h.svc.CambiarBloqueo(r.Context(), s, id, req, auth.MetaDe(r))
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, c)
}

// RoutesFerreteria se monta en /ferreteria: "Mi ferretería" en la tienda. Solo
// para la ferretería con sesión (el mismo permiso que enviar pedidos).
func (h *Handler) RoutesFerreteria(r chi.Router) {
	r.Use(h.auth.RequerirPermiso(auth.PermPedidosCrear))
	r.Get("/", h.miFerreteria)
	r.Put("/fiscal", h.editarMiFiscal)
	r.Put("/ubicacion", h.guardarUbicacion)
}

func (h *Handler) miFerreteria(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	res, err := h.svc.MiFerreteria(r.Context(), s)
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) editarMiFiscal(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var req DatosFiscales
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	res, err := h.svc.EditarMiFiscal(r.Context(), s, req, auth.MetaDe(r))
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

type ubicacionRequest struct {
	Latitud  *float64 `json:"latitud"`
	Longitud *float64 `json:"longitud"`
}

func (h *Handler) guardarUbicacion(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var req ubicacionRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	if req.Latitud == nil || req.Longitud == nil {
		httpx.WriteValidacion(w, "ubicacion", "Faltan la latitud y la longitud")
		return
	}
	res, err := h.svc.GuardarUbicacion(r.Context(), s, *req.Latitud, *req.Longitud, auth.MetaDe(r))
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) invitar(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	res, err := h.svc.Invitar(r.Context(), s, id, auth.MetaDe(r))
	if err != nil {
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, res)
}

// importar: multipart con el archivo (csv), la sucursal (sucursal_id) y la
// declaración de que las ferreterías autorizaron sus datos (autorizado=true).
// Sin ?aplicar=true es solo la vista previa.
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
	s, _ := auth.SesionDe(r.Context())
	var sucursalID *int64
	if v, err := strconv.ParseInt(r.FormValue("sucursal_id"), 10, 64); err == nil && v > 0 {
		sucursalID = &v
	}
	res, err := h.svc.Importar(r.Context(), s, sucursalID, r.FormValue("autorizado") == "true", f,
		r.URL.Query().Get("aplicar") == "true", auth.MetaDe(r))
	if err != nil {
		// Con filas con error, al aplicar: 422 con la vista para mostrarlas.
		if v, ok := validacion.Como(err); ok && len(res.Filas) > 0 {
			httpx.WriteJSON(w, http.StatusUnprocessableEntity, map[string]any{
				"error": map[string]any{"code": "validacion", "message": v.Mensaje, "campo": v.Campo},
				"vista": res,
			})
			return
		}
		h.auth.ResponderError(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}
