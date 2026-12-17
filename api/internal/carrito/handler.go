package carrito

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/go-chi/chi/v5"

	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/catalogo"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/httpx"
)

type Handler struct {
	svc  *Service
	auth *auth.Handler
}

func NuevoHandler(svc *Service, authHandler *auth.Handler) *Handler {
	return &Handler{svc: svc, auth: authHandler}
}

// Routes se monta en /carrito. Solo ferreterías con sesión.
func (h *Handler) Routes(r chi.Router) {
	r.Use(h.auth.RequerirPermiso(auth.PermCarritoUsar))
	r.Get("/", h.ver)
	r.Delete("/", h.vaciar)
	r.Put("/items/{producto_id}", h.guardar)
	r.Delete("/items/{producto_id}", h.quitar)
	r.Post("/fusionar", h.fusionar)
}

type itemResponse struct {
	Producto   catalogo.ProductoResponse `json:"producto"`
	Cantidad   int32                     `json:"cantidad"`
	Disponible bool                      `json:"disponible"`
}

type carritoResponse struct {
	Items []itemResponse `json:"items"`
	// Sucursales del carrito que tienen bloqueada a la ferretería: sus productos
	// no se pueden enviar hasta que se comunique con ellas.
	Bloqueos []catalogo.Bloqueo `json:"bloqueos"`
}

// clienteDe devuelve la ferretería de la sesión. El permiso carrito:usar es
// solo del rol cliente, que siempre tiene ferretería; se verifica igual.
func (h *Handler) clienteDe(w http.ResponseWriter, r *http.Request) (int64, bool) {
	s, _ := auth.SesionDe(r.Context())
	if s.ClienteID == nil {
		httpx.WriteError(w, http.StatusForbidden, "sin_permiso", "Ingresa con una cuenta de ferretería para comprar")
		return 0, false
	}
	return *s.ClienteID, true
}

// responder devuelve el carrito actualizado después de cada cambio: así la
// tienda nunca queda con una versión distinta a la guardada.
func (h *Handler) responder(w http.ResponseWriter, r *http.Request, clienteID int64, status int) {
	items, err := h.svc.Ver(r.Context(), clienteID)
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	bloqueos, err := h.svc.Bloqueos(r.Context(), clienteID)
	if err != nil {
		h.responderError(w, r, err)
		return
	}
	res := carritoResponse{Items: make([]itemResponse, len(items)), Bloqueos: bloqueos}
	for i, it := range items {
		res.Items[i] = itemResponse{Producto: catalogo.Respuesta(it.Producto), Cantidad: it.Cantidad, Disponible: it.Disponible}
	}
	httpx.WriteJSON(w, status, res)
}

func (h *Handler) responderError(w http.ResponseWriter, r *http.Request, err error) {
	if errors.Is(err, ErrCarritoLleno) {
		httpx.WriteError(w, http.StatusConflict, "carrito_lleno",
			"Tu carrito llegó al máximo de "+strconv.Itoa(ItemsMaximo)+" productos. Envía tu pedido o quita algunos.")
		return
	}
	if errors.Is(err, auth.ErrNoEncontrado) {
		httpx.WriteError(w, http.StatusNotFound, "producto_no_disponible", "Este producto ya no está disponible")
		return
	}
	h.auth.ResponderError(w, r, err)
}

func (h *Handler) ver(w http.ResponseWriter, r *http.Request) {
	clienteID, ok := h.clienteDe(w, r)
	if !ok {
		return
	}
	h.responder(w, r, clienteID, http.StatusOK)
}

func productoDeRuta(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(chi.URLParam(r, "producto_id"), 10, 64)
	if err != nil || id <= 0 {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "producto_id inválido")
		return 0, false
	}
	return id, true
}

type cantidadRequest struct {
	Cantidad int32 `json:"cantidad"`
}

func (h *Handler) guardar(w http.ResponseWriter, r *http.Request) {
	clienteID, ok := h.clienteDe(w, r)
	if !ok {
		return
	}
	productoID, ok := productoDeRuta(w, r)
	if !ok {
		return
	}
	var req cantidadRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	if err := h.svc.Guardar(r.Context(), clienteID, productoID, req.Cantidad); err != nil {
		h.responderError(w, r, err)
		return
	}
	h.responder(w, r, clienteID, http.StatusOK)
}

func (h *Handler) quitar(w http.ResponseWriter, r *http.Request) {
	clienteID, ok := h.clienteDe(w, r)
	if !ok {
		return
	}
	productoID, ok := productoDeRuta(w, r)
	if !ok {
		return
	}
	if err := h.svc.Quitar(r.Context(), clienteID, productoID); err != nil {
		h.responderError(w, r, err)
		return
	}
	h.responder(w, r, clienteID, http.StatusOK)
}

func (h *Handler) vaciar(w http.ResponseWriter, r *http.Request) {
	clienteID, ok := h.clienteDe(w, r)
	if !ok {
		return
	}
	if err := h.svc.Vaciar(r.Context(), clienteID); err != nil {
		h.responderError(w, r, err)
		return
	}
	h.responder(w, r, clienteID, http.StatusOK)
}

type fusionarRequest struct {
	Items []struct {
		ProductoID int64 `json:"producto_id"`
		Cantidad   int32 `json:"cantidad"`
	} `json:"items"`
}

func (h *Handler) fusionar(w http.ResponseWriter, r *http.Request) {
	clienteID, ok := h.clienteDe(w, r)
	if !ok {
		return
	}
	var req fusionarRequest
	if err := httpx.DecodeJSON(w, r, &req); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return
	}
	items := make([]ItemFusion, len(req.Items))
	for i, it := range req.Items {
		items[i] = ItemFusion{ProductoID: it.ProductoID, Cantidad: it.Cantidad}
	}
	if err := h.svc.Fusionar(r.Context(), clienteID, items); err != nil {
		h.responderError(w, r, err)
		return
	}
	h.responder(w, r, clienteID, http.StatusOK)
}
