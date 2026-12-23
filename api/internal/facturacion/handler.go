package facturacion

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

// RoutesIntegraciones se monta en /integraciones: solo el dueño (D14).
func (h *Handler) RoutesIntegraciones(r chi.Router) {
	r.Use(h.auth.RequerirPermiso(auth.PermDistribuidoraConfigurar))
	r.Get("/factus", h.conexiones)
	r.Post("/factus", h.crearConexion)
	r.Put("/factus/{id}", h.editarConexion)
	r.Get("/factus/{id}/rangos", h.rangos)
	r.Get("/factus/sucursales", h.configSucursales)
	r.Put("/factus/sucursales/{id}", h.configurarSucursal)
}

// Routes se monta en /facturacion.
func (h *Handler) Routes(r chi.Router) {
	ver := h.auth.RequerirPermiso(auth.PermFacturacionVer)
	gestiona := h.auth.RequerirPermiso(auth.PermFacturacionGestionar)
	r.With(h.auth.RequerirAlgunPermiso(auth.PermFacturacionVer, auth.PermProductosVer)).Get("/unidades", h.unidades)
	r.With(ver).Get("/documentos", h.listar)
	r.With(ver).Get("/documentos/{id}", h.obtener)
	r.With(ver).Get("/documentos/{id}/pdf", h.archivo("pdf"))
	r.With(ver).Get("/documentos/{id}/xml", h.archivo("xml"))
	r.With(ver).Get("/pendientes", h.pendientes)
	r.With(gestiona).Post("/vista-previa", h.vistaPrevia)
	r.With(gestiona).Post("/facturas", h.facturar)
	r.With(gestiona).Post("/documentos/{id}/reintentar", h.reintentar)
	r.With(gestiona).Post("/documentos/{id}/descartar", h.descartar)
	r.With(gestiona).Post("/documentos/{id}/notas-credito", h.notaCredito)
	r.With(gestiona).Post("/documentos/{id}/notas-debito", h.notaDebito)
	// La nota de ajuste corrige un documento soporte: es de compras.
	r.With(h.auth.RequerirPermiso(auth.PermComprasGestionar)).Post("/documentos/{id}/notas-ajuste", h.notaAjuste)
}

// RoutesTienda se agrega a /ferreteria: la ferretería descarga sus facturas.
func (h *Handler) RoutesTienda(r chi.Router) {
	r.Get("/facturas/{id}/pdf", h.pdfCliente)
}

func (h *Handler) error(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, ErrSoloCuenta):
		httpx.WriteError(w, http.StatusForbidden, "sin_permiso", "La facturación es de cada distribuidora.")
	case errors.Is(err, ErrSinConexion):
		httpx.WriteValidacion(w, "conexion", "Esta sucursal no tiene conexión de Factus: configúrala en Integraciones.")
	case errors.Is(err, ErrConexionInactiva):
		httpx.WriteValidacion(w, "conexion", "La conexión de Factus de esta sucursal está inactiva.")
	case errors.Is(err, ErrSinRango):
		httpx.WriteValidacion(w, "rango", "Esta sucursal no tiene rango de numeración para este documento: elígelo en Integraciones.")
	case errors.Is(err, ErrNoRechazada):
		httpx.WriteError(w, http.StatusConflict, "no_rechazada", "Solo se reintenta o descarta un documento rechazado.")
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

func numero(r *http.Request, nombre string) *int64 {
	if v, err := strconv.ParseInt(r.URL.Query().Get(nombre), 10, 64); err == nil && v > 0 {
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

// ---------------------------------------------------------------------------
// Integraciones
// ---------------------------------------------------------------------------

func (h *Handler) conexiones(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	res, err := h.svc.Conexiones(r.Context(), s)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": res})
}

func (h *Handler) crearConexion(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var in DatosConexion
	if !decodificar(w, r, &in) {
		return
	}
	c, rangos, err := h.svc.CrearConexion(r.Context(), s, in, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, map[string]any{"conexion": c, "rangos": rangos})
}

func (h *Handler) editarConexion(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var in DatosConexion
	if !decodificar(w, r, &in) {
		return
	}
	c, rangos, err := h.svc.EditarConexion(r.Context(), s, id, in, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"conexion": c, "rangos": rangos})
}

func (h *Handler) rangos(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	res, err := h.svc.Rangos(r.Context(), s, id)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": res})
}

func (h *Handler) configSucursales(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	res, err := h.svc.ConfigSucursales(r.Context(), s)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": res})
}

func (h *Handler) configurarSucursal(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var in DatosConfigSucursal
	if !decodificar(w, r, &in) {
		return
	}
	if err := h.svc.ConfigurarSucursal(r.Context(), s, id, in, auth.MetaDe(r)); err != nil {
		h.error(w, r, err)
		return
	}
	h.configSucursales(w, r)
}

// ---------------------------------------------------------------------------
// Facturación
// ---------------------------------------------------------------------------

func (h *Handler) unidades(w http.ResponseWriter, r *http.Request) {
	filas, err := h.svc.q.ListarUnidadesDian(r.Context())
	if err != nil {
		h.error(w, r, err)
		return
	}
	items := make([]map[string]string, 0, len(filas))
	for _, f := range filas {
		items = append(items, map[string]string{"codigo": f.Codigo, "nombre": f.Nombre})
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *Handler) listar(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	q := r.URL.Query()
	f := FiltroDocumentos{
		SucursalID: numero(r, "sucursal"), Tipo: q.Get("tipo"), Estado: q.Get("estado"), ClienteID: numero(r, "cliente"), Q: q.Get("q"),
		Ambiente: q.Get("ambiente"), Desde: q.Get("desde"), Hasta: q.Get("hasta"),
	}
	if p := numero(r, "pagina"); p != nil {
		f.Pagina = int32(min(*p, 100_000))
	}
	res, err := h.svc.Listar(r.Context(), s, f)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) obtener(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	d, err := h.svc.Obtener(r.Context(), s, id)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, d)
}

func (h *Handler) archivo(formato string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		s, _ := auth.SesionDe(r.Context())
		id, ok := idDeRuta(w, r)
		if !ok {
			return
		}
		if err := h.svc.ServirArchivo(r.Context(), w, r, s, id, formato, false); err != nil {
			h.error(w, r, err)
		}
	}
}

func (h *Handler) pdfCliente(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	if err := h.svc.ServirArchivo(r.Context(), w, r, s, id, "pdf", true); err != nil {
		h.error(w, r, err)
	}
}

func (h *Handler) pendientes(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	res, err := h.svc.Pendientes(r.Context(), s, numero(r, "sucursal"), numero(r, "cliente"), numero(r, "subpedido"))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": res})
}

func (h *Handler) vistaPrevia(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var in NuevaFactura
	if !decodificar(w, r, &in) {
		return
	}
	res, err := h.svc.VistaPrevia(r.Context(), s, in)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) facturar(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var in NuevaFactura
	if !decodificar(w, r, &in) {
		return
	}
	d, err := h.svc.Facturar(r.Context(), s, in, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, d)
}

func (h *Handler) reintentar(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	d, err := h.svc.Reintentar(r.Context(), s, id, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, d)
}

func (h *Handler) descartar(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	d, err := h.svc.Descartar(r.Context(), s, id, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, d)
}

func (h *Handler) notaCredito(w http.ResponseWriter, r *http.Request) { h.nota(w, r, true) }
func (h *Handler) notaDebito(w http.ResponseWriter, r *http.Request)  { h.nota(w, r, false) }

func (h *Handler) nota(w http.ResponseWriter, r *http.Request, credito bool) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var in NuevaNota
	if !decodificar(w, r, &in) {
		return
	}
	var d Documento
	var err error
	if credito {
		d, err = h.svc.NotaCredito(r.Context(), s, id, in, auth.MetaDe(r))
	} else {
		d, err = h.svc.NotaDebito(r.Context(), s, id, in, auth.MetaDe(r))
	}
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, d)
}
