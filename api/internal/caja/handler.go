package caja

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"

	"github.com/sebasBetancourt/marketplace/api/internal/archivos"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/httpx"
)

type Handler struct {
	svc      *Service
	auth     *auth.Handler
	soportes *archivos.Privado
}

func NuevoHandler(svc *Service, authHandler *auth.Handler, soportes *archivos.Privado) *Handler {
	return &Handler{svc: svc, auth: authHandler, soportes: soportes}
}

// Routes se monta en /caja (D15). Quien vende (Mostrador) abre y cierra la
// caja y registra egresos; los movimientos, los saldos y los soportes son de
// Caja (ver); lo demás, de Caja (gestionar).
func (h *Handler) Routes(r chi.Router) {
	verAlgo := h.auth.RequerirAlgunPermiso(auth.PermCajaVer, auth.PermMostradorVer)
	opera := h.auth.RequerirAlgunPermiso(auth.PermMostradorVender, auth.PermCajaGestionar)
	ver := h.auth.RequerirPermiso(auth.PermCajaVer)
	gestiona := h.auth.RequerirPermiso(auth.PermCajaGestionar)

	r.With(verAlgo).Get("/", h.resumen)
	r.With(verAlgo).Get("/turnos", h.turnos)
	r.With(verAlgo).Get("/turnos/{id}", h.turno)
	r.With(opera).Post("/turnos", h.abrir)
	r.With(opera).Post("/turnos/{id}/cerrar", h.cerrar)

	r.With(ver).Get("/movimientos", h.movimientos)

	r.With(h.auth.RequerirAlgunPermiso(auth.PermCajaVer, auth.PermMostradorVender)).Get("/categorias", h.categorias)
	r.With(gestiona).Post("/categorias", h.crearCategoria)
	r.With(gestiona).Put("/categorias/{id}", h.editarCategoria)

	r.With(opera).Post("/egresos", h.crearEgreso)
	r.With(ver).Get("/egresos", h.egresos)
	r.With(ver).Get("/egresos/{id}", h.egreso)
	r.With(ver).Get("/egresos/{id}/soporte", h.soporte)
	r.With(gestiona).Post("/egresos/{id}/anular", h.anularEgreso)

	r.With(gestiona).Post("/ingresos", h.crearIngreso)
	r.With(gestiona).Post("/ingresos/{id}/anular", h.anularIngreso)
	r.With(gestiona).Post("/traslados", h.traslado)
	r.With(gestiona).Put("/cuentas/{id}/saldo-inicial", h.saldoInicial)
}

func (h *Handler) error(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, ErrSoloCuenta):
		httpx.WriteError(w, http.StatusForbidden, "sin_permiso", "La caja la maneja cada distribuidora.")
	case errors.Is(err, ErrTurnoAbierto):
		httpx.WriteError(w, http.StatusConflict, "caja_abierta", "La caja ya está abierta. Recarga para verla.")
	case errors.Is(err, ErrTurnoCerrado):
		httpx.WriteError(w, http.StatusConflict, "turno_cerrado", "Ese turno ya está cerrado.")
	case errors.Is(err, ErrYaAnulado):
		httpx.WriteError(w, http.StatusConflict, "ya_anulado", "Ya está anulado.")
	case errors.Is(err, ErrSaldoInicial):
		httpx.WriteError(w, http.StatusConflict, "ya_tiene_saldo_inicial", "La cuenta ya tiene saldo inicial. Corrígelo con un ingreso o un egreso.")
	case errors.Is(err, ErrCategoriaExiste):
		httpx.WriteValidacion(w, "nombre", "Ya existe una categoría con ese nombre")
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

func pagina(r *http.Request) int32 {
	if v, err := strconv.ParseInt(r.URL.Query().Get("pagina"), 10, 32); err == nil && v > 0 {
		return int32(v)
	}
	return 1
}

func decodificar(w http.ResponseWriter, r *http.Request, v any) bool {
	if err := httpx.DecodeJSON(w, r, v); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return false
	}
	return true
}

// ---------------------------------------------------------------------------
// Turnos
// ---------------------------------------------------------------------------

func (h *Handler) resumen(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	res, err := h.svc.Resumen(r.Context(), s, numero(r, "sucursal"), s.Puede(auth.PermCajaVer))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) turnos(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	res, err := h.svc.Turnos(r.Context(), s, numero(r, "sucursal"), pagina(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": res})
}

func (h *Handler) turno(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	t, err := h.svc.ObtenerTurno(r.Context(), s, id)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, t)
}

func (h *Handler) abrir(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var req struct {
		SucursalID *int64 `json:"sucursal_id"`
		Base       int64  `json:"base"`
	}
	if !decodificar(w, r, &req) {
		return
	}
	t, err := h.svc.AbrirTurno(r.Context(), s, req.SucursalID, req.Base, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, t)
}

func (h *Handler) cerrar(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var req struct {
		Contado int64  `json:"contado"`
		Nota    string `json:"nota"`
	}
	if !decodificar(w, r, &req) {
		return
	}
	t, err := h.svc.CerrarTurno(r.Context(), s, id, req.Contado, req.Nota, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, t)
}

// ---------------------------------------------------------------------------
// Movimientos
// ---------------------------------------------------------------------------

func (h *Handler) movimientos(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	q := r.URL.Query()
	f := FiltroMovimientos{
		SucursalID: numero(r, "sucursal"), TurnoID: numero(r, "turno"), CuentaID: numero(r, "cuenta"),
		Medio: q.Get("medio"), Origen: q.Get("origen"), Desde: q.Get("desde"), Hasta: q.Get("hasta"), Pagina: pagina(r),
	}
	if f.Medio != "" && f.Medio != Efectivo && f.Medio != Transferencia {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "medio inválido")
		return
	}
	res, err := h.svc.Movimientos(r.Context(), s, f)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

// ---------------------------------------------------------------------------
// Categorías
// ---------------------------------------------------------------------------

func (h *Handler) categorias(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	res, err := h.svc.Categorias(r.Context(), s)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": res})
}

func (h *Handler) crearCategoria(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var req struct {
		Nombre string `json:"nombre"`
	}
	if !decodificar(w, r, &req) {
		return
	}
	c, err := h.svc.CrearCategoria(r.Context(), s, req.Nombre)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, c)
}

func (h *Handler) editarCategoria(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var req struct {
		Nombre string `json:"nombre"`
		Activa bool   `json:"activa"`
	}
	if !decodificar(w, r, &req) {
		return
	}
	c, err := h.svc.EditarCategoria(r.Context(), s, id, req.Nombre, req.Activa)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, c)
}

// ---------------------------------------------------------------------------
// Egresos
// ---------------------------------------------------------------------------

// crearEgreso acepta JSON o multipart: el campo "datos" (el mismo JSON) y el
// archivo "soporte" (foto o PDF de hasta 10 MB).
func (h *Handler) crearEgreso(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var in NuevoEgreso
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
			nombre, err := h.soportes.Guardar(f)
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
	e, err := h.svc.CrearEgreso(r.Context(), s, in, adjunto, auth.MetaDe(r))
	if err != nil {
		if adjunto != "" {
			_ = h.soportes.Borrar(adjunto)
		}
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, e)
}

func (h *Handler) egresos(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	q := r.URL.Query()
	f := FiltroEgresos{
		SucursalID: numero(r, "sucursal"), CategoriaID: numero(r, "categoria"),
		Desde: q.Get("desde"), Hasta: q.Get("hasta"), Pagina: pagina(r),
	}
	switch q.Get("deducible") {
	case "si":
		v := true
		f.Deducible = &v
	case "no":
		v := false
		f.Deducible = &v
	}
	res, err := h.svc.Egresos(r.Context(), s, f)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) egreso(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	e, err := h.svc.ObtenerEgreso(r.Context(), s, id)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, e)
}

// soporte: el archivo solo sale con sesión, permiso y la sucursal a la vista.
func (h *Handler) soporte(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	nombre, err := h.svc.Soporte(r.Context(), s, id)
	if err != nil {
		h.error(w, r, err)
		return
	}
	h.soportes.Servir(w, r, nombre, fmt.Sprintf("soporte-egreso-%d", id))
}

func (h *Handler) anularEgreso(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var req struct {
		Motivo string `json:"motivo"`
	}
	if !decodificar(w, r, &req) {
		return
	}
	e, err := h.svc.AnularEgreso(r.Context(), s, id, req.Motivo, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, e)
}

// ---------------------------------------------------------------------------
// Otros ingresos, traslados y saldo inicial
// ---------------------------------------------------------------------------

func (h *Handler) crearIngreso(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var in NuevoIngreso
	if !decodificar(w, r, &in) {
		return
	}
	id, err := h.svc.CrearIngreso(r.Context(), s, in, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, map[string]int64{"id": id})
}

func (h *Handler) anularIngreso(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var req struct {
		Motivo string `json:"motivo"`
	}
	if !decodificar(w, r, &req) {
		return
	}
	if err := h.svc.AnularIngreso(r.Context(), s, id, req.Motivo, auth.MetaDe(r)); err != nil {
		h.error(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) traslado(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var in NuevoTraslado
	if !decodificar(w, r, &in) {
		return
	}
	id, err := h.svc.CrearTraslado(r.Context(), s, in, auth.MetaDe(r))
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, map[string]int64{"id": id})
}

func (h *Handler) saldoInicial(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	id, ok := idDeRuta(w, r)
	if !ok {
		return
	}
	var in NuevoSaldoInicial
	if !decodificar(w, r, &in) {
		return
	}
	if err := h.svc.SaldoInicial(r.Context(), s, id, in, auth.MetaDe(r)); err != nil {
		h.error(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
