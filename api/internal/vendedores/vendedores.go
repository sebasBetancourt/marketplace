// Package vendedores lleva a quién se le atribuye una venta (fase 9, pregunta
// 6 de docs/plan-fase8-9-compras-informes.md). Un vendedor es de la cuenta y
// puede estar enlazado a un usuario del equipo. Cada cliente puede tener uno
// asignado por sucursal; el pedido y la venta de mostrador copian el suyo
// (o el de quien confirma o vende), y se puede cambiar en el pedido.
package vendedores

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/httpx"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
	"github.com/sebasBetancourt/marketplace/api/internal/sucursales"
)

var ErrSoloCuenta = errors.New("los vendedores son de cada distribuidora")

type Service struct {
	pool  *pgxpool.Pool
	q     *db.Queries
	audit *auditoria.Registrador
	tel   func(string) (string, error)
}

func NuevoService(pool *pgxpool.Pool, audit *auditoria.Registrador, tel func(string) (string, error)) *Service {
	return &Service{pool: pool, q: db.New(pool), audit: audit, tel: tel}
}

func cuentaDe(actor auth.Sesion) (int64, error) {
	if actor.ProveedorID == nil {
		return 0, ErrSoloCuenta
	}
	return *actor.ProveedorID, nil
}

type Vendedor struct {
	ID        int64   `json:"id"`
	Nombre    string  `json:"nombre"`
	Telefono  *string `json:"telefono"`
	UsuarioID *int64  `json:"usuario_id"`
	Usuario   *string `json:"usuario"`
	Activo    bool    `json:"activo"`
	Clientes  int32   `json:"clientes"`
}

type Datos struct {
	Nombre    string `json:"nombre"`
	Telefono  string `json:"telefono"`
	UsuarioID *int64 `json:"usuario_id"`
	Activo    *bool  `json:"activo"`
}

func (s *Service) Listar(ctx context.Context, actor auth.Sesion) ([]Vendedor, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return nil, err
	}
	filas, err := s.q.ListarVendedores(ctx, prov)
	if err != nil {
		return nil, err
	}
	res := make([]Vendedor, 0, len(filas))
	for _, f := range filas {
		v := Vendedor{ID: f.ID, Nombre: f.Nombre, Activo: f.Activo, Clientes: f.Clientes}
		if f.Telefono.Valid {
			v.Telefono = &f.Telefono.String
		}
		if f.UsuarioID.Valid {
			v.UsuarioID, v.Usuario = &f.UsuarioID.Int64, &f.Usuario.String
		}
		res = append(res, v)
	}
	return res, nil
}

func (s *Service) validar(ctx context.Context, prov int64, in Datos) (string, pgtype.Text, pgtype.Int8, error) {
	nombre, err := validacion.Texto("nombre", in.Nombre, 120, true)
	if err != nil {
		return "", pgtype.Text{}, pgtype.Int8{}, validacion.Nuevo("nombre", "Escribe el nombre del vendedor")
	}
	tel := pgtype.Text{}
	if t := strings.TrimSpace(in.Telefono); t != "" {
		n, err := s.tel(t)
		if err != nil {
			return "", tel, pgtype.Int8{}, validacion.Nuevo("telefono", "Teléfono inválido")
		}
		tel = pgtype.Text{String: n, Valid: true}
	}
	usuario := pgtype.Int8{}
	if in.UsuarioID != nil {
		ok, err := s.q.UsuarioDeCuenta(ctx, db.UsuarioDeCuentaParams{ID: *in.UsuarioID, ProveedorID: pgtype.Int8{Int64: prov, Valid: true}})
		if err != nil {
			return "", tel, usuario, err
		}
		if !ok {
			return "", tel, usuario, validacion.Nuevo("usuario_id", "El usuario no es de tu equipo")
		}
		usuario = pgtype.Int8{Int64: *in.UsuarioID, Valid: true}
	}
	return nombre, tel, usuario, nil
}

func errorDuplicado(err error) error {
	if r, ok := database.ViolacionUnica(err); ok {
		if strings.Contains(r, "usuario") {
			return validacion.Nuevo("usuario_id", "Ese usuario ya está enlazado a otro vendedor")
		}
		return validacion.Nuevo("nombre", "Ya hay un vendedor con ese nombre")
	}
	return err
}

func (s *Service) evento(ctx context.Context, q *db.Queries, actor auth.Sesion, prov int64, accion, entidad string, id int64, m auth.Meta, datos map[string]any) {
	s.audit.RegistrarCon(ctx, q, auditoria.Evento{
		UsuarioID: &actor.UsuarioID, ProveedorID: &prov, Accion: accion, Entidad: entidad, EntidadID: &id,
		IP: m.IP, UserAgent: m.UserAgent, Datos: datos,
	})
}

func (s *Service) Crear(ctx context.Context, actor auth.Sesion, in Datos, m auth.Meta) error {
	prov, err := cuentaDe(actor)
	if err != nil {
		return err
	}
	nombre, tel, usuario, err := s.validar(ctx, prov, in)
	if err != nil {
		return err
	}
	return database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		id, err := q.CrearVendedor(ctx, db.CrearVendedorParams{ProveedorID: prov, Nombre: nombre, Telefono: tel, UsuarioID: usuario})
		if err != nil {
			return errorDuplicado(err)
		}
		s.evento(ctx, q, actor, prov, auditoria.VendedorGuardado, "vendedor", id, m, map[string]any{"nombre": nombre})
		return nil
	})
}

func (s *Service) Editar(ctx context.Context, actor auth.Sesion, id int64, in Datos, m auth.Meta) error {
	prov, err := cuentaDe(actor)
	if err != nil {
		return err
	}
	nombre, tel, usuario, err := s.validar(ctx, prov, in)
	if err != nil {
		return err
	}
	activo := in.Activo == nil || *in.Activo
	return database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		n, err := q.EditarVendedor(ctx, db.EditarVendedorParams{
			ID: id, ProveedorID: prov, Nombre: nombre, Telefono: tel, UsuarioID: usuario, Activo: activo,
		})
		if err != nil {
			return errorDuplicado(err)
		}
		if n == 0 {
			return auth.ErrNoEncontrado
		}
		s.evento(ctx, q, actor, prov, auditoria.VendedorGuardado, "vendedor", id, m, map[string]any{"nombre": nombre, "activo": activo})
		return nil
	})
}

// Asignar fija (o quita, con nil) el vendedor de un cliente en una sucursal.
func (s *Service) Asignar(ctx context.Context, actor auth.Sesion, clienteID int64, sucursalID *int64, vendedorID *int64, m auth.Meta) error {
	prov, err := cuentaDe(actor)
	if err != nil {
		return err
	}
	suc, err := sucursales.Resolver(ctx, s.q, actor, sucursalID)
	if err != nil {
		return err
	}
	return database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		vendedor := pgtype.Int8{}
		if vendedorID != nil {
			ok, err := q.VendedorActivo(ctx, db.VendedorActivoParams{ID: *vendedorID, ProveedorID: prov})
			if err != nil {
				return err
			}
			if !ok {
				return validacion.Nuevo("vendedor_id", "Elige un vendedor activo")
			}
			vendedor = pgtype.Int8{Int64: *vendedorID, Valid: true}
		}
		n, err := q.AsignarVendedorCliente(ctx, db.AsignarVendedorClienteParams{
			VendedorID: vendedor, ClienteID: clienteID, SucursalID: suc, ProveedorID: prov,
		})
		if err != nil {
			return err
		}
		if n == 0 {
			return auth.ErrNoEncontrado
		}
		s.evento(ctx, q, actor, prov, auditoria.VendedorAsignado, "cliente", clienteID, m,
			map[string]any{"sucursal_id": suc, "vendedor_id": vendedorID})
		return nil
	})
}

// CambiarDeSubpedido corrige el vendedor de un pedido (de la cuenta y una sucursal visible).
func (s *Service) CambiarDeSubpedido(ctx context.Context, actor auth.Sesion, subpedidoID int64, vendedorID *int64, m auth.Meta) error {
	prov, err := cuentaDe(actor)
	if err != nil {
		return err
	}
	return database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		sp, err := q.SubpedidoParaCambio(ctx, subpedidoID)
		if database.NoEncontrado(err) || (err == nil && sp.ProveedorID != prov) {
			return auth.ErrNoEncontrado
		}
		if err != nil {
			return err
		}
		if _, err := actor.SucursalesVisibles(&sp.SucursalID); err != nil {
			return auth.ErrNoEncontrado
		}
		vendedor := pgtype.Int8{}
		if vendedorID != nil {
			ok, err := q.VendedorActivo(ctx, db.VendedorActivoParams{ID: *vendedorID, ProveedorID: prov})
			if err != nil {
				return err
			}
			if !ok {
				return validacion.Nuevo("vendedor_id", "Elige un vendedor activo")
			}
			vendedor = pgtype.Int8{Int64: *vendedorID, Valid: true}
		}
		if err := q.FijarVendedorSubpedido(ctx, db.FijarVendedorSubpedidoParams{ID: subpedidoID, VendedorID: vendedor}); err != nil {
			return err
		}
		s.evento(ctx, q, actor, prov, auditoria.VendedorAsignado, "subpedido", subpedidoID, m, map[string]any{"vendedor_id": vendedorID})
		return nil
	})
}

// ---------------------------------------------------------------------------
// HTTP: /vendedores
// ---------------------------------------------------------------------------

type Handler struct {
	svc  *Service
	auth *auth.Handler
}

func NuevoHandler(svc *Service, a *auth.Handler) *Handler { return &Handler{svc: svc, auth: a} }

func (h *Handler) Routes(r chi.Router) {
	r.With(h.auth.RequerirAlgunPermiso(auth.PermClientesVer, auth.PermPedidosVer, auth.PermInformesVer)).Get("/", h.listar)
	admin := h.auth.RequerirPermiso(auth.PermClientesAdministrar)
	r.With(admin).Post("/", h.crear)
	r.With(admin).Put("/{id}", h.editar)
	r.With(admin).Put("/clientes/{id}", h.asignar)
	r.With(h.auth.RequerirPermiso(auth.PermPedidosGestionar)).Put("/subpedidos/{id}", h.cambiarSubpedido)
}

func (h *Handler) error(w http.ResponseWriter, r *http.Request, err error) {
	if errors.Is(err, ErrSoloCuenta) {
		httpx.WriteError(w, http.StatusForbidden, "sin_permiso", "Los vendedores son de cada distribuidora.")
		return
	}
	h.auth.ResponderError(w, r, err)
}

func id(w http.ResponseWriter, r *http.Request) (int64, bool) {
	v, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || v <= 0 {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", "id inválido")
		return 0, false
	}
	return v, true
}

func leer(w http.ResponseWriter, r *http.Request, v any) bool {
	if err := httpx.DecodeJSON(w, r, v); err != nil {
		httpx.WriteError(w, http.StatusBadRequest, "solicitud_invalida", err.Error())
		return false
	}
	return true
}

func (h *Handler) listar(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	res, err := h.svc.Listar(r.Context(), s)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"items": res})
}

func (h *Handler) crear(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	var in Datos
	if !leer(w, r, &in) {
		return
	}
	if err := h.svc.Crear(r.Context(), s, in, auth.MetaDe(r)); err != nil {
		h.error(w, r, err)
		return
	}
	res, err := h.svc.Listar(r.Context(), s)
	if err != nil {
		h.error(w, r, err)
		return
	}
	httpx.WriteJSON(w, http.StatusCreated, map[string]any{"items": res})
}

func (h *Handler) editar(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	v, ok := id(w, r)
	if !ok {
		return
	}
	var in Datos
	if !leer(w, r, &in) {
		return
	}
	if err := h.svc.Editar(r.Context(), s, v, in, auth.MetaDe(r)); err != nil {
		h.error(w, r, err)
		return
	}
	h.listar(w, r)
}

func (h *Handler) asignar(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	cliente, ok := id(w, r)
	if !ok {
		return
	}
	var in struct {
		SucursalID *int64 `json:"sucursal_id"`
		VendedorID *int64 `json:"vendedor_id"`
	}
	if !leer(w, r, &in) {
		return
	}
	if err := h.svc.Asignar(r.Context(), s, cliente, in.SucursalID, in.VendedorID, auth.MetaDe(r)); err != nil {
		h.error(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) cambiarSubpedido(w http.ResponseWriter, r *http.Request) {
	s, _ := auth.SesionDe(r.Context())
	sp, ok := id(w, r)
	if !ok {
		return
	}
	var in struct {
		VendedorID *int64 `json:"vendedor_id"`
	}
	if !leer(w, r, &in) {
		return
	}
	if err := h.svc.CambiarDeSubpedido(r.Context(), s, sp, in.VendedorID, auth.MetaDe(r)); err != nil {
		h.error(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
