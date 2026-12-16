package bonos

import (
	"context"
	"slices"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
	"github.com/sebasBetancourt/marketplace/api/internal/sucursales"
)

const (
	maxNotaAjuste  = 300
	maxMontoAjuste = 100_000_000
)

// SaldoProveedor: billetera de una ferretería con un vendedor (una sucursal).
// Los campos proveedor_* son de la sucursal, como en el resto de la tienda.
type SaldoProveedor struct {
	SucursalID         int64      `json:"sucursal_id"`
	ProveedorSlug      string     `json:"proveedor_slug"`
	ProveedorNombre    string     `json:"proveedor_nombre"`
	Saldo              int64      `json:"saldo"`
	PorVencer          int64      `json:"por_vencer"` // vence en los próximos 15 días
	ProximoVencimiento *time.Time `json:"proximo_vencimiento"`
	// Bono que ganará cuando le entreguen sus pedidos abiertos (con los precios que puede ver).
	Pendiente int64 `json:"pendiente"`
	// Líneas con bono cuyo precio todavía no conoce (el pendiente puede ser mayor).
	PendienteSinPrecio int64 `json:"pendiente_sin_precio"`
}

type Movimiento struct {
	ID              int64                      `json:"id"`
	Tipo            db.TipoMovimientoBilletera `json:"tipo"`
	Monto           int64                      `json:"monto"`
	Nota            *string                    `json:"nota"`
	CreadoEn        time.Time                  `json:"creado_en"`
	ProveedorSlug   string                     `json:"proveedor_slug"`
	ProveedorNombre string                     `json:"proveedor_nombre"`
	PedidoID        *int64                     `json:"pedido_id"`
	SubpedidoID     *int64                     `json:"subpedido_id"`
	VenceEn         *time.Time                 `json:"vence_en"` // del bono abonado
}

// Billetera devuelve el saldo de la ferretería con cada sucursal y lo que
// tiene pendiente por ganar. proveedorID y sucursales (nil = sin filtro)
// limitan a lo que ve un usuario del panel.
func (s *Service) Billetera(ctx context.Context, clienteID int64, proveedorID *int64, sucursales []int64) ([]SaldoProveedor, error) {
	saldos, err := s.q.SaldosCliente(ctx, db.SaldosClienteParams{
		ClienteID: clienteID, ProveedorID: opcional(proveedorID), SucursalIds: sucursales,
	})
	if err != nil {
		return nil, err
	}
	pendientes, err := s.q.BonosPendientesCliente(ctx, clienteID)
	if err != nil {
		return nil, err
	}
	res := []SaldoProveedor{}
	pos := map[int64]int{}
	for _, f := range saldos {
		pos[f.SucursalID] = len(res)
		sp := SaldoProveedor{
			SucursalID: f.SucursalID, ProveedorSlug: f.ProveedorSlug, ProveedorNombre: f.ProveedorNombre,
			Saldo: f.Saldo, PorVencer: f.PorVencer,
		}
		if f.ProximoVencimiento.Valid {
			t := f.ProximoVencimiento.Time
			sp.ProximoVencimiento = &t
		}
		res = append(res, sp)
	}
	for _, p := range pendientes {
		if proveedorID != nil && p.ProveedorID != *proveedorID {
			continue
		}
		if sucursales != nil && !slices.Contains(sucursales, p.SucursalID) {
			continue
		}
		i, ok := pos[p.SucursalID]
		if !ok {
			i = len(res)
			res = append(res, SaldoProveedor{SucursalID: p.SucursalID, ProveedorSlug: p.ProveedorSlug, ProveedorNombre: p.ProveedorNombre})
		}
		res[i].Pendiente, res[i].PendienteSinPrecio = p.Estimado, p.SinPrecio
	}
	return res, nil
}

func (s *Service) Movimientos(ctx context.Context, clienteID int64, proveedorID *int64, sucursales []int64, pagina, porPagina int32) ([]Movimiento, error) {
	filas, err := s.q.MovimientosBilletera(ctx, db.MovimientosBilleteraParams{
		ClienteID: clienteID, ProveedorID: opcional(proveedorID), SucursalIds: sucursales,
		Limite: porPagina, Desplazamiento: (pagina - 1) * porPagina,
	})
	if err != nil {
		return nil, err
	}
	res := make([]Movimiento, len(filas))
	for i, f := range filas {
		res[i] = Movimiento{
			ID: f.ID, Tipo: f.Tipo, Monto: f.Monto, Nota: ptrTexto(f.Nota), CreadoEn: f.CreadoEn.Time,
			ProveedorSlug: f.ProveedorSlug, ProveedorNombre: f.ProveedorNombre,
			PedidoID: ptrInt8(f.PedidoID), SubpedidoID: ptrInt8(f.PedidoProveedorID),
		}
		if f.VenceEn.Valid {
			t := f.VenceEn.Time
			res[i].VenceEn = &t
		}
	}
	return res, nil
}

// clienteVisible: un usuario de una cuenta solo ve la billetera de sus clientes
// en las sucursales que tiene; el superadmin ve todas. Devuelve los filtros de
// cuenta y de sucursales a aplicar (nil = sin filtro).
func (s *Service) clienteVisible(ctx context.Context, actor auth.Sesion, clienteID int64, sucursalID *int64) (*int64, []int64, error) {
	if actor.ProveedorID == nil {
		if actor.Rol == db.RolUsuarioSuperadmin {
			return nil, nil, nil
		}
		return nil, nil, auth.ErrNoEncontrado
	}
	sucursales, err := actor.SucursalesVisibles(sucursalID)
	if err != nil {
		return nil, nil, err
	}
	es, err := s.q.ClienteEsDeProveedor(ctx, db.ClienteEsDeProveedorParams{
		ProveedorID: *actor.ProveedorID, ClienteID: clienteID, SucursalIds: sucursales,
	})
	if err != nil {
		return nil, nil, err
	}
	if !es {
		return nil, nil, auth.ErrNoEncontrado
	}
	return actor.ProveedorID, sucursales, nil
}

// BilleteraPanel: lo que ve un usuario del panel en la ficha de su cliente.
func (s *Service) BilleteraPanel(ctx context.Context, actor auth.Sesion, clienteID int64, sucursalID *int64, pagina, porPagina int32) ([]SaldoProveedor, []Movimiento, error) {
	prov, sucursales, err := s.clienteVisible(ctx, actor, clienteID, sucursalID)
	if err != nil {
		return nil, nil, err
	}
	saldos, err := s.Billetera(ctx, clienteID, prov, sucursales)
	if err != nil {
		return nil, nil, err
	}
	movs, err := s.Movimientos(ctx, clienteID, prov, sucursales, pagina, porPagina)
	return saldos, movs, err
}

// Ajustar suma (monto > 0) o resta (monto < 0) saldo a mano en la billetera
// del cliente con una sucursal (sin ella, la principal), con motivo
// obligatorio. Lo hace un usuario de la cuenta con bonos:administrar.
func (s *Service) Ajustar(ctx context.Context, actor auth.Sesion, clienteID int64, sucursalID *int64, monto int64, motivo string, m auth.Meta) error {
	if actor.ProveedorID == nil {
		return ErrSoloDistribuidora
	}
	prov := *actor.ProveedorID
	sucursal, err := sucursales.Resolver(ctx, s.q, actor, sucursalID)
	if err != nil {
		return err
	}
	if _, _, err := s.clienteVisible(ctx, actor, clienteID, &sucursal); err != nil {
		return err
	}
	if monto == 0 || monto > maxMontoAjuste || monto < -maxMontoAjuste {
		return validacion.Nuevof("monto", "El ajuste debe ser distinto de 0 y de máximo %s", Pesos(maxMontoAjuste))
	}
	motivo, err = validacion.Texto("motivo", motivo, maxNotaAjuste, true)
	if err != nil {
		return err
	}
	bil := Billetera{ProveedorID: prov, SucursalID: sucursal}
	return database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		if monto > 0 {
			err = AjustePositivo(ctx, q, bil, clienteID, monto, actor.UsuarioID, motivo)
		} else {
			err = Usar(ctx, q, bil, clienteID, nil, -monto, db.TipoMovimientoBilleteraAjuste, &actor.UsuarioID, motivo, "esta ferretería")
		}
		if err != nil {
			return err
		}
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &actor.UsuarioID, ProveedorID: &prov, Accion: auditoria.BilleteraAjuste,
			Entidad: "cliente", EntidadID: &clienteID, IP: m.IP, UserAgent: m.UserAgent,
			Datos: map[string]any{"monto": monto, "motivo": motivo, "sucursal_id": sucursal},
		})
		return nil
	})
}

// EscalonesDe devuelve los escalones de bono vigentes hoy de cada producto
// visible en la tienda (los que no tienen bono no aparecen). El catálogo lo
// usa para mostrar las insignias.
func EscalonesDe(ctx context.Context, q *db.Queries, ids []int64) (map[int64][]Escalon, error) {
	res := map[int64][]Escalon{}
	if len(ids) == 0 {
		return res, nil
	}
	productos, err := q.ProductosParaBono(ctx, ids)
	if err != nil {
		return nil, err
	}
	reglas := map[int64][]ReglaVigente{} // por sucursal
	ahora := time.Now()
	for _, p := range productos {
		rs, ok := reglas[p.SucursalID]
		if !ok {
			if rs, err = ReglasEn(ctx, q, p.SucursalID, ahora); err != nil {
				return nil, err
			}
			reglas[p.SucursalID] = rs
		}
		e := Escalones(Linea{ProductoID: p.ID, CategoriaID: ptrInt8(p.CategoriaID), PadreID: ptrInt8(p.PadreID)}, rs)
		if len(e) > 0 {
			res[p.ID] = e
		}
	}
	return res, nil
}

func (s *Service) EscalonesDe(ctx context.Context, ids []int64) (map[int64][]Escalon, error) {
	return EscalonesDe(ctx, s.q, ids)
}

// ---------------------------------------------------------------------------
// Reporte (fase 5)
// ---------------------------------------------------------------------------

type ClienteSaldo struct {
	ID                 int64      `json:"id"`
	RazonSocial        string     `json:"razon_social"`
	ProveedorNombre    string     `json:"proveedor_nombre"`
	SucursalNombre     string     `json:"sucursal_nombre"`
	Saldo              int64      `json:"saldo"`
	ProximoVencimiento *time.Time `json:"proximo_vencimiento"`
}

// Reporte: lo emitido, usado, vencido y ajustado en el periodo, y lo que la
// distribuidora debe hoy en bonos.
type Reporte struct {
	Desde     string         `json:"desde"`
	Hasta     string         `json:"hasta"`
	Emitido   int64          `json:"emitido"` // abonos
	Bonos     int64          `json:"bonos"`   // cantidad de bonos ganados
	Usado     int64          `json:"usado"`   // usado en pedidos, neto de devoluciones
	Vencido   int64          `json:"vencido"`
	Ajustes   int64          `json:"ajustes"`    // neto (+/-)
	Saldo     int64          `json:"saldo"`      // hoy: lo que se debe a los clientes
	PorVencer int64          `json:"por_vencer"` // hoy: vence en 15 días
	Reservado int64          `json:"reservado"`  // hoy: separado en pedidos sin confirmar
	ConSaldo  int64          `json:"clientes_con_saldo"`
	Clientes  []ClienteSaldo `json:"clientes"`
}

var bogota = func() *time.Location {
	l, err := time.LoadLocation("America/Bogota")
	if err != nil {
		return time.FixedZone("COT", -5*3600)
	}
	return l
}()

// Reporte entre dos fechas de Colombia (inclusive). La distribuidora ve lo
// suyo; el superadmin y el operador sin distribuidora, todo.
func (s *Service) Reporte(ctx context.Context, actor auth.Sesion, sucursalID *int64, desde, hasta string) (Reporte, error) {
	d, err := time.ParseInLocation(formatoFecha, desde, bogota)
	if err != nil {
		return Reporte{}, validacion.Nuevo("desde", "Fecha de inicio inválida")
	}
	h, err := time.ParseInLocation(formatoFecha, hasta, bogota)
	if err != nil {
		return Reporte{}, validacion.Nuevo("hasta", "Fecha de fin inválida")
	}
	if h.Before(d) {
		return Reporte{}, validacion.Nuevo("hasta", "La fecha de fin no puede ser antes del inicio")
	}
	if h.Sub(d) > 366*24*time.Hour {
		return Reporte{}, validacion.Nuevo("hasta", "El periodo puede ser de máximo un año")
	}
	prov := alcance(actor)
	r := Reporte{Desde: desde, Hasta: hasta, Clientes: []ClienteSaldo{}}
	suc, err := actor.SucursalesVisibles(sucursalID)
	if err != nil {
		return r, err
	}
	movs, err := s.q.ReporteMovimientosBonos(ctx, db.ReporteMovimientosBonosParams{
		Desde: pgtype.Timestamptz{Time: d, Valid: true}, Hasta: pgtype.Timestamptz{Time: h.AddDate(0, 0, 1), Valid: true},
		ProveedorID: prov, SucursalIds: suc,
	})
	if err != nil {
		return r, err
	}
	for _, m := range movs {
		switch m.Tipo {
		case db.TipoMovimientoBilleteraAbono:
			r.Emitido, r.Bonos = m.Total, m.Cantidad
		case db.TipoMovimientoBilleteraUso:
			r.Usado -= m.Total
		case db.TipoMovimientoBilleteraDevolucion:
			r.Usado -= m.Total
		case db.TipoMovimientoBilleteraVencimiento:
			r.Vencido = -m.Total
		case db.TipoMovimientoBilleteraAjuste:
			r.Ajustes = m.Total
		}
	}
	saldos, err := s.q.ReporteSaldosBonos(ctx, db.ReporteSaldosBonosParams{ProveedorID: prov, SucursalIds: suc})
	if err != nil {
		return r, err
	}
	r.Saldo, r.PorVencer, r.ConSaldo = saldos.Saldo, saldos.PorVencer, saldos.Clientes
	if r.Reservado, err = s.q.ReporteReservadoBonos(ctx, db.ReporteReservadoBonosParams{ProveedorID: prov, SucursalIds: suc}); err != nil {
		return r, err
	}
	clientes, err := s.q.ReporteClientesBonos(ctx, db.ReporteClientesBonosParams{ProveedorID: prov, SucursalIds: suc, Limite: 10})
	if err != nil {
		return r, err
	}
	for _, c := range clientes {
		cs := ClienteSaldo{
			ID: c.ID, RazonSocial: c.RazonSocial, ProveedorNombre: c.ProveedorNombre, SucursalNombre: c.SucursalNombre,
			Saldo: c.Saldo,
		}
		if c.ProximoVencimiento.Valid {
			t := c.ProximoVencimiento.Time
			cs.ProximoVencimiento = &t
		}
		r.Clientes = append(r.Clientes, cs)
	}
	return r, nil
}
