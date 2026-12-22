package informes

import (
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/csvx"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/httpx"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/limite"
)

// Exportar es más pesado que ver: 20 descargas por minuto por IP.
const (
	limiteExportar  = 20
	ventanaExportar = time.Minute
)

type Handler struct {
	svc  *Service
	auth *auth.Handler
}

func NuevoHandler(svc *Service, a *auth.Handler) *Handler { return &Handler{svc: svc, auth: a} }

// Routes se monta en /informes. Cada informe pide además el módulo de sus datos (D9).
func (h *Handler) Routes(r chi.Router) {
	r.Use(h.auth.RequerirPermiso(auth.PermInformesVer))
	r.Get("/", h.disponibles)
	r.Get("/{clave}", h.ver)
	r.With(h.auth.RequerirPermiso(auth.PermInformesExportar), limite.PorIP(limiteExportar, ventanaExportar)).
		Get("/{clave}/csv", h.csv)
}

func (h *Handler) error(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, ErrSoloCuenta):
		httpx.WriteError(w, http.StatusForbidden, "sin_permiso", "Los informes son de cada distribuidora.")
	case errors.Is(err, ErrSinPermiso):
		httpx.WriteError(w, http.StatusForbidden, "sin_permiso", "No tienes acceso a los datos de este informe.")
	case errors.Is(err, ErrNoExiste):
		httpx.WriteError(w, http.StatusNotFound, "no_encontrado", "Ese informe no existe.")
	default:
		h.auth.ResponderError(w, r, err)
	}
}

func filtroDe(r *http.Request) Filtro {
	q := r.URL.Query()
	f := Filtro{Desde: q.Get("desde"), Hasta: q.Get("hasta"), Agrupar: q.Get("agrupar"), Vista: q.Get("vista"), Pagina: 1}
	if v, err := strconv.ParseInt(q.Get("sucursal"), 10, 64); err == nil && v > 0 {
		f.SucursalID = &v
	}
	if p, err := strconv.Atoi(q.Get("pagina")); err == nil && p > 0 {
		f.Pagina = min(p, 10_000)
	}
	return f
}

func (h *Handler) disponibles(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	httpx.WriteJSON(w, http.StatusOK, map[string]any{
		"items": h.svc.Disponibles(s), "exportar": s.Puede(auth.PermInformesExportar),
	})
}

func (h *Handler) ver(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	inf, err := h.svc.Armar(r.Context(), s, chi.URLParam(r, "clave"), filtroDe(r), false)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, inf)
}

// csv descarga el informe (D8): UTF-8 con BOM, punto y coma, montos en pesos
// enteros y fechas AAAA-MM-DD. Varias tablas van una tras otra con su título.
func (h *Handler) csv(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	inf, err := h.svc.Armar(r.Context(), s, chi.URLParam(r, "clave"), filtroDe(r), true)
	if err != nil {
		h.error(w, r, err)
		return
	}
	sucursal := "todas"
	if inf.Sucursal != nil {
		sucursal = "sucursal-" + strconv.FormatInt(*inf.Sucursal, 10)
	}
	nombre := fmt.Sprintf("informe-%s-%s-%s_%s.csv", inf.Clave, sucursal, inf.Desde, inf.Hasta)
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="`+nombre+`"`)
	w.Header().Set("Cache-Control", "no-store")
	esc, err := csvx.NuevoEscritor(w)
	if err != nil {
		return
	}
	for i, t := range inf.Tablas {
		if len(inf.Tablas) > 1 {
			if i > 0 {
				_ = esc.Fila()
			}
			_ = esc.Fila(csvx.Texto(t.Titulo))
		}
		titulos := make([]csvx.Valor, len(t.Columnas))
		for j, c := range t.Columnas {
			titulos[j] = csvx.Texto(c.Titulo)
		}
		_ = esc.Fila(titulos...)
		for n, f := range t.Filas {
			if n >= maxFilasCSV {
				break
			}
			_ = esc.Fila(valores(t.Columnas, f)...)
		}
		if t.Totales != nil {
			fila := valores(t.Columnas, t.Totales)
			fila[0] = csvx.Texto("Total")
			_ = esc.Fila(fila...)
		}
	}
	_ = esc.Terminar()
	h.svc.Exportado(r.Context(), s, inf, auth.MetaDe(r))
}

func valores(cols []Columna, f Fila) []csvx.Valor {
	res := make([]csvx.Valor, len(cols))
	for i, c := range cols {
		switch v := f[c.Clave].(type) {
		case int64:
			res[i] = csvx.Numero(v)
		case string:
			res[i] = csvx.Texto(v)
		default:
			res[i] = csvx.Texto("")
		}
	}
	return res
}
