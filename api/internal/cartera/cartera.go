// Package cartera: cuentas por cobrar, recibos de caja y saldo a favor
// (docs/plan-fase3-cartera.md).
//
// La cuenta por cobrar nace del subpedido confirmado A CRÉDITO (no de la
// factura: hay ventas que nunca se facturan) y vence a partir de la ENTREGA.
// El contado no crea cuenta. El saldo nunca se guarda: total + movimientos.
package cartera

import (
	"context"
	"time"
	_ "time/tzdata" // la fecha de Colombia no depende de la zona del servidor

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

const (
	Contado = "contado"
	Credito = "credito"
)

var bogota = func() *time.Location {
	loc, err := time.LoadLocation("America/Bogota")
	if err != nil {
		panic(err) // time/tzdata viene en el binario
	}
	return loc
}()

// Hoy: la fecha en Colombia (D4). Vencida, por entregar y edades dependen de ella.
func Hoy() time.Time { return Dia(time.Now()) }

// Dia: el día en Colombia de un instante, como fecha sin hora (medianoche UTC).
func Dia(t time.Time) time.Time {
	y, m, d := t.In(bogota).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

func Fecha(t time.Time) pgtype.Date { return pgtype.Date{Time: t, Valid: true} }

// Venta: cómo se vende un subpedido al confirmarlo.
type Venta struct {
	FormaPago string // contado | credito
	PlazoDias int32  // solo a crédito
}

// Condicion: lo que se sugiere al confirmar (la condición del cliente en la
// sucursal) y el cupo.
type Condicion struct {
	FormaPago string `json:"forma_pago"`
	PlazoDias int32  `json:"plazo_dias"` // el del cliente o el de la sucursal
	// null para quien no tiene el permiso de ver Cartera.
	Cupo *Cupo `json:"cupo"`
}

type Cupo struct {
	Limite     *int64 `json:"limite"` // null = sin cupo
	Usado      int64  `json:"usado"`  // saldo de las cuentas no anuladas, también las por entregar
	Disponible *int64 `json:"disponible"`
}

func CondicionDe(ctx context.Context, q *db.Queries, sucursalID, clienteID int64) (Condicion, error) {
	c, err := q.CondicionDeVenta(ctx, db.CondicionDeVentaParams{SucursalID: sucursalID, ClienteID: clienteID})
	if err != nil {
		return Condicion{}, err
	}
	usado, err := q.CupoUsado(ctx, db.CupoUsadoParams{SucursalID: sucursalID, ClienteID: clienteID})
	if err != nil {
		return Condicion{}, err
	}
	res := Condicion{FormaPago: c.FormaPago, PlazoDias: c.PlazoCreditoDefecto, Cupo: &Cupo{Usado: usado}}
	if c.PlazoDias.Valid {
		res.PlazoDias = c.PlazoDias.Int32
	}
	if c.Cupo.Valid {
		disp := c.Cupo.Int64 - usado
		res.Cupo.Limite, res.Cupo.Disponible = &c.Cupo.Int64, &disp
	}
	return res, nil
}

// ResolverVenta: lo pedido al confirmar o, si falta, la condición del cliente.
// A crédito sin plazo: el del cliente o, si no tiene, el de la sucursal.
func ResolverVenta(cond Condicion, forma string, plazo *int32) (Venta, error) {
	if forma == "" {
		forma = cond.FormaPago
	}
	switch forma {
	case Contado:
		return Venta{FormaPago: Contado}, nil
	case Credito:
		v := Venta{FormaPago: Credito, PlazoDias: cond.PlazoDias}
		if plazo != nil {
			v.PlazoDias = *plazo
		}
		if v.PlazoDias < 1 || v.PlazoDias > 365 {
			return Venta{}, validacion.Nuevo("plazo_dias", "El plazo debe estar entre 1 y 365 días")
		}
		return v, nil
	}
	return Venta{}, validacion.Nuevo("forma_pago", "Elige contado o crédito")
}

// Totales congelados de la cuenta (los calcula pedidos.CalcularTotales).
type Totales struct{ Subtotal, Descuento, IVA, Total int64 }

type NuevaCuenta struct {
	ProveedorID, SucursalID, ClienteID, SubpedidoID int64
	Fecha                                           time.Time  // confirmación
	EntregadoEn                                     *time.Time // si ya se entregó (pedidos viejos, D12)
	PlazoDias                                       int32
	Totales                                         Totales
	UsuarioID                                       int64
}

// CrearCuenta registra la cuenta por cobrar de un subpedido a crédito. Con
// total cero (el bono lo cubrió todo) no hay nada que cobrar: no se crea.
func CrearCuenta(ctx context.Context, q *db.Queries, c NuevaCuenta) (int64, bool, error) {
	if c.Totales.Total <= 0 {
		return 0, false, nil
	}
	p := db.CrearCuentaPedidoParams{
		ProveedorID: c.ProveedorID, SucursalID: c.SucursalID, ClienteID: c.ClienteID,
		PedidoProveedorID: pgtype.Int8{Int64: c.SubpedidoID, Valid: true},
		Fecha:             Fecha(c.Fecha), PlazoDias: pgtype.Int4{Int32: c.PlazoDias, Valid: true},
		Subtotal: c.Totales.Subtotal, Descuento: c.Totales.Descuento, Iva: c.Totales.IVA, Total: c.Totales.Total,
		CreadoPor: pgtype.Int8{Int64: c.UsuarioID, Valid: true},
	}
	if c.EntregadoEn != nil {
		p.EntregadoEn = Fecha(*c.EntregadoEn)
	}
	id, err := q.CrearCuentaPedido(ctx, p)
	return id, err == nil, err
}

// FijarEntrega: al entregar el subpedido empieza a correr el plazo (D5). Sin
// cuenta (contado) no hace nada.
func FijarEntrega(ctx context.Context, q *db.Queries, subpedidoID int64, fecha time.Time) error {
	return q.FijarEntregaCuenta(ctx, db.FijarEntregaCuentaParams{
		Fecha: Fecha(fecha), PedidoProveedorID: pgtype.Int8{Int64: subpedidoID, Valid: true},
	})
}

// CuentaPedido: la cuenta de un subpedido, para su detalle en el panel.
type CuentaPedido struct {
	ID          int64      `json:"id"`
	Total       int64      `json:"total"`
	Saldo       int64      `json:"saldo"`
	PlazoDias   int32      `json:"plazo_dias"`
	EntregadoEn *time.Time `json:"entregado_en"`
	VenceEn     *time.Time `json:"vence_en"` // null = por entregar
	Estado      string     `json:"estado"`   // por_entregar | al_dia | vencida | pagada | anulada
}

func CuentaDe(ctx context.Context, q *db.Queries, subpedidoID int64) (*CuentaPedido, error) {
	c, err := q.CuentaDeSubpedido(ctx, pgtype.Int8{Int64: subpedidoID, Valid: true})
	if database.NoEncontrado(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	res := &CuentaPedido{ID: c.ID, Total: c.Total, Saldo: c.Saldo, PlazoDias: c.PlazoDias.Int32}
	if c.EntregadoEn.Valid {
		res.EntregadoEn = &c.EntregadoEn.Time
	}
	if c.VenceEn.Valid {
		res.VenceEn = &c.VenceEn.Time
	}
	res.Estado = EstadoCuenta(c.AnuladaEn.Valid, c.Saldo, res.VenceEn, Hoy())
	return res, nil
}

// EstadoCuenta se calcula, no se guarda (D4): vencida = vence antes de hoy y
// tiene saldo.
func EstadoCuenta(anulada bool, saldo int64, venceEn *time.Time, hoy time.Time) string {
	switch {
	case anulada:
		return "anulada"
	case saldo <= 0:
		return "pagada"
	case venceEn == nil:
		return "por_entregar"
	case venceEn.Before(hoy):
		return "vencida"
	}
	return "al_dia"
}
