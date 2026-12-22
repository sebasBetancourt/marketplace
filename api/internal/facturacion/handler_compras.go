package facturacion

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"

	"github.com/sebasBetancourt/marketplace/api/internal/archivos"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/httpx"
)

// RoutesCompras se monta en /compras (fase 8).
func (h *Handler) RoutesCompras(r chi.Router) {
	ver := h.auth.RequerirPermiso(auth.PermComprasVer)
	gestiona := h.auth.RequerirPermiso(auth.PermComprasGestionar)
	r.With(ver).Get("/", h.compras)
	r.With(ver).Get("/{id}", h.compra)
	r.With(ver).Get("/{id}/adjunto", h.adjuntoCompra)
	r.With(gestiona).Post("/vista-previa", h.vistaPreviaCompra)
	r.With(gestiona).Post("/", h.registrarCompra)
	r.With(gestiona).Post("/{id}/anular", h.anularCompra)
}

// RoutesTerceros se monta en /terceros: a quién se le compra.
func (h *Handler) RoutesTerceros(r chi.Router) {
	ver := h.auth.RequerirPermiso(auth.PermComprasVer)
	gestiona := h.auth.RequerirPermiso(auth.PermComprasGestionar)
	r.With(ver).Get("/", h.terceros)
	r.With(ver).Get("/{id}", h.tercero)
	r.With(gestiona).Post("/", h.crearTercero)
	r.With(gestiona).Put("/{id}", h.editarTercero)
}

func (h *Handler) errorCompra(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, ErrCompraAnulada):
		httpx.WriteError(w, http.StatusConflict, "compra_anulada", "La compra ya está anulada.")
	case errors.Is(err, ErrCompraConSoporte):
		httpx.WriteError(w, http.StatusConflict, "compra_con_soporte",
			"La compra tiene un documento soporte: si fue rechazado, descártalo; si ya está validado, corrígelo con una nota de ajuste.")
	default:
		h.error(w, r, err)
	}
}

func (h *Handler) terceros(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	q := r.URL.Query()
	pagina := int32(1)
	if p := numero(r, "pagina"); p != nil {
		pagina = int32(min(*p, 10_000))
	}
	items, total, err := h.svc.Terceros(r.Context(), s, q.Get("q"), q.Get("todos") != "1", pagina)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": items, "total": total, "pagina": pagina})
}

func (h *Handler) tercero(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	t, err := h.svc.Tercero(r.Context(), s, id)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, t)
}

func (h *Handler) crearTercero(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var in DatosTercero
	if !decodificar(w, r, &in) {
		return
	}
	t, err := h.svc.CrearTercero(r.Context(), s, in, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, t)
}

func (h *Handler) editarTercero(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var in DatosTercero
	if !decodificar(w, r, &in) {
		return
	}
	t, err := h.svc.EditarTercero(r.Context(), s, id, in, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, t)
}

func (h *Handler) compras(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	q := r.URL.Query()
	f := FiltroCompras{
		SucursalID: numero(r, "sucursal"), TerceroID: numero(r, "tercero"), Soporte: q.Get("soporte"),
		Desde: q.Get("desde"), Hasta: q.Get("hasta"), Q: q.Get("q"), Pagina: 1,
	}
	if p := numero(r, "pagina"); p != nil {
		f.Pagina = int32(min(*p, 10_000))
	}
	if f.Soporte != "" && f.Soporte != SoporteFacturaProveedor && f.Soporte != SoporteDocumento {
		f.Soporte = ""
	}
	res, err := h.svc.Compras(r.Context(), s, f)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) compra(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	c, err := h.svc.Compra(r.Context(), s, id)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, c)
}

func (h *Handler) adjuntoCompra(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	nombre, err := h.svc.Adjunto(r.Context(), s, id)
	if err != nil {
		h.error(w, r, err)
		return
	}
	h.svc.archivos.Servir(w, r, nombre, "factura-compra")
}

func (h *Handler) vistaPreviaCompra(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var in NuevaCompra
	if !decodificar(w, r, &in) {
		return
	}
	res, err := h.svc.VistaPreviaCompra(r.Context(), s, in)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

// registrarCompra acepta JSON o multipart: el campo "datos" (el mismo JSON) y
// el archivo "soporte" (la factura del proveedor, foto o PDF de hasta 10 MB).
func (h *Handler) registrarCompra(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var in NuevaCompra
	adjunto := ""
	if strings.HasPrefix(r.Header.Get("Content-Type"), "multipart/form-data") {
		r.Body = http.MaxBytesReader(w, r.Body, 11<<20)
		if err := r.ParseMultipartForm(11 << 20); err != nil {
			httpx.WriteValidacion(w, "soporte", "Sube una foto o un PDF de hasta 10 MB")
			return
		}
		if err := json.Unmarshal([]byte(r.FormValue("datos")), &in); err != nil {
			httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "datos inválidos")
			return
		}
		if f, _, err := r.FormFile("soporte"); err == nil {
			defer f.Close()
			nombre, err := h.svc.archivos.Guardar(f)
			if errors.Is(err, archivos.ErrSoporteTipo) || errors.Is(err, archivos.ErrSoporteMuyGrande) {
				httpx.WriteValidacion(w, "soporte", err.Error())
				return
			}
			if err != nil {
				h.error(w, r, err)
				return
			}
			adjunto = nombre
		}
	} else if !decodificar(w, r, &in) {
		return
	}
	c, err := h.svc.RegistrarCompra(r.Context(), s, in, adjunto, auth.MetaDe(r))
	if err != nil {
		if adjunto != "" {
			_ = h.svc.archivos.Borrar(adjunto)
		}
		h.errorCompra(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, c)
}

func (h *Handler) anularCompra(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var in struct {
		Motivo string `json:"motivo"`
	}
	if !decodificar(w, r, &in) {
		return
	}
	c, err := h.svc.AnularCompra(r.Context(), s, id, in.Motivo, auth.MetaDe(r))
	if err != nil {
		h.errorCompra(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, c)
}

func (h *Handler) notaAjuste(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var in NuevaNotaAjuste
	if !decodificar(w, r, &in) {
		return
	}
	d, err := h.svc.NotaAjuste(r.Context(), s, id, in, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, d)
}
