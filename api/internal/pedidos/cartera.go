package pedidos

// Enlace con la cartera (docs/plan-fase3-cartera.md, paso 3): al confirmar se
// decide contado o crédito y, a crédito, nace la cuenta por cobrar con los
// totales congelados; al entregar empieza a correr el plazo. Un pedido de
// contado se cobra al entregarlo y el dinero entra a la caja (fase 5, D12b).

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/caja"
	"github.com/sebasBetancourt/marketplace/api/internal/cartera"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

// VentaPedida: lo que elige quien confirma (vacío = la condición del cliente)
// y, al entregar un pedido de contado, cómo lo pagaron.
type VentaPedida struct {
	FormaPago string
	PlazoDias *int32
	Pagos     []caja.Pago
}

var ErrYaEnCartera = errors.New("el subpedido ya tiene su forma de pago")

// totalesDe calcula los totales con los precios guardados y el bono aplicado.
func totalesDe(ctx context.Context, q *db.Queries, subID int64) (Totales, error) {
	filas, err := q.LineasParaTotales(ctx, subID)
	if err != nil {
		return Totales{}, err
	}
	b, err := q.SubpedidoBono(ctx, subID)
	if err != nil {
		return Totales{}, err
	}
	lineas := make([]LineaTotal, len(filas))
	for i, f := range filas {
		lineas[i] = LineaTotal{Cantidad: f.Cantidad, IvaPct: f.IvaPct}
		if f.Precio.Valid {
			lineas[i].Precio = &f.Precio.Int64
		}
	}
	return CalcularTotales(lineas, b.BonoAplicado.Int64), nil
}

// cobrarAlEntregar: un pedido de contado se cobra completo al entregarlo, con
// uno o dos medios, y el dinero entra a la caja de la sucursal. A crédito se
// cobra con recibos de caja; un pedido de antes de la cartera no se cobra aquí.
func cobrarAlEntregar(ctx context.Context, q *db.Queries, actor auth.Sesion, sp db.SubpedidoParaCambioRow,
	pagos []caja.Pago, m auth.Meta, audit *auditoria.Registrador) error {
	if !sp.FormaPago.Valid || sp.FormaPago.String != cartera.Contado {
		if len(pagos) > 0 {
			return validacion.Nuevo("pagos", "Este pedido no es de contado: sus pagos se registran en Cartera")
		}
		return nil
	}
	t, err := totalesDe(ctx, q, sp.ID)
	if err != nil {
		return err
	}
	if err := caja.ValidarPagos(pagos, t.Total); err != nil {
		return err
	}
	if err := caja.RegistrarPagos(ctx, q, caja.Movimiento{
		ProveedorID: sp.ProveedorID, SucursalID: sp.SucursalID, Valor: t.Total, Origen: caja.OrigenCobroPedido,
		Fecha: cartera.Hoy(), UsuarioID: actor.UsuarioID, SubpedidoID: &sp.ID,
	}, pagos); err != nil {
		return err
	}
	medios := make([]string, len(pagos))
	for i, p := range pagos {
		medios[i] = p.Medio
	}
	audit.RegistrarCon(ctx, q, auditoria.Evento{
		UsuarioID: &actor.UsuarioID, ProveedorID: &sp.ProveedorID, Accion: auditoria.CobroPedido,
		Entidad: "pedido_proveedor", EntidadID: &sp.ID, IP: m.IP, UserAgent: m.UserAgent,
		Datos: map[string]any{"total": t.Total, "medios": medios},
	})
	return nil
}

// registrarVenta fija la forma de pago del subpedido y, a crédito, crea su
// cuenta por cobrar. fecha es la de la confirmación; entregadoEn, si ya se
// entregó (pedidos viejos).
func registrarVenta(ctx context.Context, q *db.Queries, actor auth.Sesion, sp db.SubpedidoParaCambioRow,
	pedida VentaPedida, fecha time.Time, entregadoEn *time.Time, m auth.Meta, audit *auditoria.Registrador) error {
	cond, err := cartera.CondicionDe(ctx, q, sp.SucursalID, sp.ClienteID)
	if err != nil {
		return err
	}
	v, err := cartera.ResolverVenta(cond, pedida.FormaPago, pedida.PlazoDias)
	if err != nil {
		return err
	}
	if err := q.FijarFormaPagoSubpedido(ctx, db.FijarFormaPagoSubpedidoParams{
		ID: sp.ID, FormaPago: pgtype.Text{String: v.FormaPago, Valid: true},
	}); err != nil {
		return err
	}
	if v.FormaPago != cartera.Credito {
		return nil
	}
	t, err := totalesDe(ctx, q, sp.ID)
	if err != nil {
		return err
	}
	cuentaID, creada, err := cartera.CrearCuenta(ctx, q, cartera.NuevaCuenta{
		ProveedorID: sp.ProveedorID, SucursalID: sp.SucursalID, ClienteID: sp.ClienteID, SubpedidoID: sp.ID,
		Fecha: fecha, EntregadoEn: entregadoEn, PlazoDias: v.PlazoDias, UsuarioID: actor.UsuarioID,
		Totales: cartera.Totales{Subtotal: t.Subtotal, Descuento: t.Descuento, IVA: t.IVA, Total: t.Total},
	})
	if err != nil || !creada {
		return err
	}
	datos := map[string]any{"subpedido_id": sp.ID, "total": t.Total, "plazo_dias": v.PlazoDias}
	// Superar el cupo avisa, no bloquea: queda anotado.
	if cond.Cupo != nil && cond.Cupo.Disponible != nil && t.Total > *cond.Cupo.Disponible {
		datos["supera_cupo"] = t.Total - *cond.Cupo.Disponible
	}
	audit.RegistrarCon(ctx, q, auditoria.Evento{
		UsuarioID: &actor.UsuarioID, ProveedorID: &sp.ProveedorID, Accion: auditoria.CuentaCreada,
		Entidad: "cuenta_por_cobrar", EntidadID: &cuentaID, IP: m.IP, UserAgent: m.UserAgent, Datos: datos,
	})
	return nil
}

// RegistrarEnCartera (D12): un subpedido confirmado o entregado antes de la
// fase 3 no tiene forma de pago ni cuenta. Se registra con las fechas en que
// se confirmó y se entregó.
func (s *Service) RegistrarEnCartera(ctx context.Context, actor auth.Sesion, id int64, pedida VentaPedida, m auth.Meta) error {
	return database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		sp, err := bloquear(ctx, q, actor, id)
		if err != nil {
			return err
		}
		if sp.Estado != db.EstadoPedidoConfirmado && sp.Estado != db.EstadoPedidoEntregado {
			return validacion.Nuevo("estado", "Solo se registran en cartera los pedidos confirmados o entregados")
		}
		if sp.FormaPago.Valid {
			return ErrYaEnCartera
		}
		fecha := fechaDeEstado(ctx, q, sp.ID, db.EstadoPedidoConfirmado)
		var entregado *time.Time
		if sp.Estado == db.EstadoPedidoEntregado {
			f := fechaDeEstado(ctx, q, sp.ID, db.EstadoPedidoEntregado)
			entregado = &f
		}
		return registrarVenta(ctx, q, actor, sp, pedida, fecha, entregado, m, s.audit)
	})
}

// fechaDeEstado: el día (en Colombia) en que el subpedido pasó a ese estado; hoy si no hay registro.
func fechaDeEstado(ctx context.Context, q *db.Queries, subID int64, estado db.EstadoPedido) time.Time {
	f, err := q.FechaEstadoSubpedido(ctx, db.FechaEstadoSubpedidoParams{PedidoProveedorID: subID, Estado: estado})
	if err != nil || !f.Valid {
		return cartera.Hoy()
	}
	return f.Time
}
