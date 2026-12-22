// Package caja lleva el dinero de cada sucursal (docs/plan-fase5-mostrador-caja.md):
// el efectivo por turnos y las cuentas bancarias, con un registro de solo
// inserción (movimientos_caja). El saldo nunca se guarda: se suma.
//
// Registrar es la única puerta de entrada al registro y la usan también la
// cartera (recibos), los pedidos (cobro de contado) y el mostrador. Toda
// escritura en efectivo bloquea el turno abierto de la sucursal, así se
// serializa con el cierre y ninguna salida deja el efectivo en negativo.
package caja

import (
	"context"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

const (
	Efectivo      = "efectivo"
	Transferencia = "transferencia"

	valorMaximo = 1_000_000_000_000 // un billón de pesos
)

// Orígenes de un movimiento (el CHECK de movimientos_caja).
const (
	OrigenVenta            = "venta"
	OrigenAnulacionVenta   = "anulacion_venta"
	OrigenDevolucion       = "devolucion"
	OrigenRecibo           = "recibo"
	OrigenAnulacionRecibo  = "anulacion_recibo"
	OrigenCobroPedido      = "cobro_pedido"
	OrigenIngreso          = "ingreso"
	OrigenAnulacionIngreso = "anulacion_ingreso"
	OrigenEgreso           = "egreso"
	OrigenAnulacionEgreso  = "anulacion_egreso"
	OrigenTraslado         = "traslado"
	OrigenSaldoInicial     = "saldo_inicial"
	// Facturación (fases 6 y 7).
	OrigenCobroFactura          = "cobro_factura"
	OrigenAnulacionCobroFactura = "anulacion_cobro_factura"
	OrigenDevolucionSaldoFavor  = "devolucion_saldo_favor"
	// Compras (fase 8): lo que devuelve el vendedor por una nota de ajuste.
	OrigenReintegroCompra          = "reintegro_compra"
	OrigenAnulacionReintegroCompra = "anulacion_reintegro_compra"
)

// ErrCajaCerrada: no hay turno abierto en la sucursal y el movimiento es en efectivo.
var ErrCajaCerrada = validacion.Nuevo("caja", "La caja de esta sucursal está cerrada: ábrela para recibir o entregar efectivo")

// Pesos: "$ 1.234.567", como en los mensajes que lee la persona.
func Pesos(v int64) string {
	signo := ""
	if v < 0 {
		signo, v = "-", -v
	}
	s := strconv.FormatInt(v, 10)
	var b strings.Builder
	for i, c := range s {
		if i > 0 && (len(s)-i)%3 == 0 {
			b.WriteByte('.')
		}
		b.WriteRune(c)
	}
	return signo + "$ " + b.String()
}

// Pago: cómo se pagó (o se devolvió) una parte de un valor.
type Pago struct {
	Medio            string `json:"medio"` // efectivo | transferencia
	CuentaBancariaID *int64 `json:"cuenta_bancaria_id"`
	Valor            int64  `json:"valor"`
}

// ValidarPagos: uno o dos pagos (a lo sumo uno por medio) que suman el total.
// Así se registra un pago total con dos medios distintos (D6).
func ValidarPagos(pagos []Pago, total int64) error {
	if total == 0 {
		if len(pagos) > 0 {
			return validacion.Nuevo("pagos", "No hay nada que cobrar")
		}
		return nil
	}
	if len(pagos) == 0 {
		return validacion.Nuevo("pagos", "Registra cómo pagó: efectivo, transferencia o los dos")
	}
	if len(pagos) > 2 {
		return validacion.Nuevo("pagos", "Se puede pagar con dos medios como máximo")
	}
	suma := int64(0)
	for i, p := range pagos {
		switch p.Medio {
		case Efectivo:
			if p.CuentaBancariaID != nil {
				return validacion.Nuevo("pagos", "Un pago en efectivo no lleva cuenta bancaria")
			}
		case Transferencia:
			if p.CuentaBancariaID == nil {
				return validacion.Nuevo("pagos", "Elige la cuenta a la que entró la transferencia")
			}
		default:
			return validacion.Nuevo("pagos", "Elige efectivo o transferencia")
		}
		if i == 1 && pagos[0].Medio == p.Medio {
			return validacion.Nuevo("pagos", "Con dos pagos, uno es en efectivo y el otro por transferencia")
		}
		if p.Valor <= 0 || p.Valor > valorMaximo {
			return validacion.Nuevo("pagos", "Cada pago debe ser mayor que cero")
		}
		suma += p.Valor
	}
	if suma != total {
		return validacion.Nuevof("pagos", "Los pagos suman %s y el total es %s", Pesos(suma), Pesos(total))
	}
	return nil
}

// Movimiento que se registra. Valor positivo entra; negativo sale. El documento
// de origen va en el campo que corresponde a Origen.
type Movimiento struct {
	ProveedorID, SucursalID int64
	Medio                   string
	CuentaBancariaID        *int64
	Valor                   int64
	Origen                  string
	Fecha                   time.Time // día en Colombia
	UsuarioID               int64

	VentaID, DevolucionID, ReciboID, SubpedidoID, IngresoID, EgresoID, TrasladoID, DocumentoID, SaldoFavorID, CompraID *int64
}

// Registrar escribe un movimiento dentro de la transacción de quien llama.
// En efectivo exige el turno abierto (lo bloquea) y no deja salir más de lo
// que hay. Por transferencia revisa que la cuenta sea de la sucursal; una
// anulación no exige que la cuenta siga activa. Devuelve el turno en que quedó.
func Registrar(ctx context.Context, q *db.Queries, m Movimiento) (pgtype.Int8, error) {
	turno := pgtype.Int8{}
	cuenta := pgtype.Int8{}
	switch m.Medio {
	case Efectivo:
		t, err := q.TurnoAbiertoParaEscribir(ctx, m.SucursalID)
		if database.NoEncontrado(err) {
			return turno, ErrCajaCerrada
		}
		if err != nil {
			return turno, err
		}
		turno = pgtype.Int8{Int64: t.ID, Valid: true}
		if m.Valor < 0 {
			hay, err := q.EfectivoDelTurno(ctx, t.ID)
			if err != nil {
				return turno, err
			}
			if hay+m.Valor < 0 {
				return turno, validacion.Nuevof("valor", "En la caja hay %s en efectivo", Pesos(hay))
			}
		}
	case Transferencia:
		if m.CuentaBancariaID == nil {
			return turno, validacion.Nuevo("cuenta_bancaria_id", "Elige la cuenta bancaria")
		}
		if err := cuentaDeSucursal(ctx, q, m.ProveedorID, m.SucursalID, *m.CuentaBancariaID, strings.HasPrefix(m.Origen, "anulacion_")); err != nil {
			return turno, err
		}
		cuenta = pgtype.Int8{Int64: *m.CuentaBancariaID, Valid: true}
		// El turno abierto, si hay, solo para mostrar la transferencia en su cierre.
		if id, err := q.TurnoAbiertoID(ctx, m.SucursalID); err == nil {
			turno = pgtype.Int8{Int64: id, Valid: true}
		} else if !database.NoEncontrado(err) {
			return turno, err
		}
	default:
		return turno, validacion.Nuevo("medio", "Elige efectivo o transferencia")
	}
	err := q.CrearMovimientoCaja(ctx, db.CrearMovimientoCajaParams{
		ProveedorID: m.ProveedorID, SucursalID: m.SucursalID, Medio: m.Medio, TurnoID: turno, CuentaBancariaID: cuenta,
		Valor: m.Valor, Origen: m.Origen, Fecha: pgtype.Date{Time: m.Fecha, Valid: true},
		VentaID: opcional(m.VentaID), DevolucionID: opcional(m.DevolucionID), ReciboID: opcional(m.ReciboID),
		SubpedidoID: opcional(m.SubpedidoID), IngresoID: opcional(m.IngresoID), EgresoID: opcional(m.EgresoID),
		TrasladoID: opcional(m.TrasladoID), DocumentoID: opcional(m.DocumentoID), SaldoFavorID: opcional(m.SaldoFavorID),
		CompraID: opcional(m.CompraID), CreadoPor: m.UsuarioID,
	})
	return turno, err
}

// RegistrarPagos registra cada pago como un movimiento del mismo origen.
func RegistrarPagos(ctx context.Context, q *db.Queries, base Movimiento, pagos []Pago) error {
	for _, p := range pagos {
		m := base
		m.Medio, m.CuentaBancariaID = p.Medio, p.CuentaBancariaID
		m.Valor = p.Valor
		if base.Valor < 0 {
			m.Valor = -p.Valor
		}
		if _, err := Registrar(ctx, q, m); err != nil {
			return err
		}
	}
	return nil
}

// cuentaDeSucursal: la cuenta es de la cuenta (proveedor) y la usa la sucursal
// (suya o compartida). Para mover dinero nuevo, además, activa.
func cuentaDeSucursal(ctx context.Context, q *db.Queries, prov, sucursal, id int64, aunInactiva bool) error {
	if aunInactiva {
		cb, err := q.CuentaBancariaDeCuenta(ctx, db.CuentaBancariaDeCuentaParams{ID: id, ProveedorID: prov})
		if database.NoEncontrado(err) || (err == nil && cb.SucursalID.Valid && cb.SucursalID.Int64 != sucursal) {
			return validacion.Nuevo("cuenta_bancaria_id", "La cuenta bancaria no es de esta sucursal")
		}
		return err
	}
	_, err := q.CuentaBancariaUsable(ctx, db.CuentaBancariaUsableParams{
		ID: id, ProveedorID: prov, SucursalID: pgtype.Int8{Int64: sucursal, Valid: true},
	})
	if database.NoEncontrado(err) {
		return validacion.Nuevo("cuenta_bancaria_id", "La cuenta bancaria no existe, está inactiva o es de otra sucursal")
	}
	return err
}

func opcional(v *int64) pgtype.Int8 {
	if v == nil {
		return pgtype.Int8{}
	}
	return pgtype.Int8{Int64: *v, Valid: true}
}

// Numero: "VM-0001", "RC-0012".
func Numero(prefijo string, numero int32) string { return fmt.Sprintf("%s-%04d", prefijo, numero) }
