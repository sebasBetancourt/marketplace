package cartera

// Escrituras de cartera (docs/plan-fase3-cartera.md, paso 4): recibos de caja,
// anulaciones, saldo a favor y cuentas bancarias.
//
// El dinero de cada recibo entra a la caja (fase 5, D12): el efectivo al turno
// abierto de la sucursal (sin turno abierto no se registra) y la transferencia
// a su cuenta. Un recibo de antes de la caja no tiene movimiento que revertir.
//
// Cada escritura sobre un cliente en una sucursal toma un bloqueo de
// transacción (pg_advisory_xact_lock) antes de leer saldos: dos pagos o
// anulaciones simultáneos se aplican uno detrás del otro y ningún saldo queda
// negativo. Nada se borra: un error se corrige con una reversión.

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/caja"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
	"github.com/sebasBetancourt/marketplace/api/internal/sucursales"
)

const (
	valorMaximo     = 1_000_000_000_000 // un billón de pesos
	maxReferencia   = 100
	maxNotas        = 500
	maxMotivo       = 300
	maxBanco        = 80
	maxTitular      = 120
	diasAtrasMaximo = 3 * 365 // un pago no se registra con fecha de hace más de 3 años
)

var (
	ErrSoloCuenta      = errors.New("solo la distribuidora registra movimientos de cartera")
	ErrReciboAnulado   = errors.New("el recibo ya está anulado")
	ErrFavorUsado      = errors.New("el saldo a favor de este recibo ya se usó")
	ErrCuentaConAbonos = errors.New("la cuenta tiene abonos")
)

type Service struct {
	pool  *pgxpool.Pool
	q     *db.Queries
	audit *auditoria.Registrador
	// Normaliza teléfonos a E.164 (el de auth), para la importación.
	telefono func(string) (string, error)
}

func NuevoService(pool *pgxpool.Pool, audit *auditoria.Registrador, telefono func(string) (string, error)) *Service {
	return &Service{pool: pool, q: db.New(pool), audit: audit, telefono: telefono}
}

// cuentaDe: las escrituras son de la distribuidora (el superadmin solo consulta).
func cuentaDe(actor auth.Sesion) (int64, error) {
	if actor.ProveedorID == nil {
		return 0, ErrSoloCuenta
	}
	return *actor.ProveedorID, nil
}

func (s *Service) evento(ctx context.Context, q *db.Queries, actor auth.Sesion, accion, entidad string, id int64, m auth.Meta, datos map[string]any) {
	s.audit.RegistrarCon(ctx, q, auditoria.Evento{
		UsuarioID: &actor.UsuarioID, ProveedorID: actor.ProveedorID, Accion: accion,
		Entidad: entidad, EntidadID: &id, IP: m.IP, UserAgent: m.UserAgent, Datos: datos,
	})
}

func bloquearCliente(ctx context.Context, q *db.Queries, sucursalID, clienteID int64) error {
	return q.BloquearCarteraCliente(ctx, db.BloquearCarteraClienteParams{SucursalID: int32(sucursalID), ClienteID: int32(clienteID)})
}

// esCliente: la ferretería tiene vínculo con la sucursal (está en sus clientes).
func esCliente(ctx context.Context, q *db.Queries, proveedorID, sucursalID, clienteID int64) error {
	ok, err := q.ClienteEnSucursales(ctx, db.ClienteEnSucursalesParams{
		ClienteID: clienteID, ProveedorID: pgtype.Int8{Int64: proveedorID, Valid: true}, SucursalIds: []int64{sucursalID},
	})
	if err != nil {
		return err
	}
	if !ok {
		return auth.ErrNoEncontrado
	}
	return nil
}

func texto(s string) pgtype.Text { return pgtype.Text{String: s, Valid: s != ""} }

// Enmascarar: "****1234" (los últimos 4 dígitos de una cuenta bancaria).
func Enmascarar(numero string) string {
	if len(numero) <= 4 {
		return numero
	}
	return "****" + numero[len(numero)-4:]
}

// ---------------------------------------------------------------------------
// Recibos de caja
// ---------------------------------------------------------------------------

type Aplicacion struct {
	CuentaID int64 `json:"cuenta_id"`
	Monto    int64 `json:"monto"`
}

type NuevoRecibo struct {
	SucursalID       *int64        `json:"sucursal_id"` // sin ella, la principal
	ClienteID        int64         `json:"cliente_id"`
	Fecha            string        `json:"fecha"` // AAAA-MM-DD; vacía = hoy
	Valor            int64         `json:"valor"`
	Medio            string        `json:"medio"` // efectivo | transferencia
	CuentaBancariaID *int64        `json:"cuenta_bancaria_id"`
	Referencia       string        `json:"referencia"`
	Notas            string        `json:"notas"`
	Aplicaciones     *[]Aplicacion `json:"aplicaciones"` // null = reparto automático (D7); [] = anticipo
}

func leerFecha(texto string) (time.Time, error) {
	hoy := Hoy()
	if texto == "" {
		return hoy, nil
	}
	f, err := time.Parse(time.DateOnly, texto)
	if err != nil {
		return time.Time{}, validacion.Nuevo("fecha", "Fecha inválida")
	}
	if f.After(hoy) {
		return time.Time{}, validacion.Nuevo("fecha", "La fecha del pago no puede ser futura")
	}
	if hoy.Sub(f) > diasAtrasMaximo*24*time.Hour {
		return time.Time{}, validacion.Nuevo("fecha", "La fecha del pago es demasiado antigua")
	}
	return f, nil
}

// repartir: el pago va a las cuentas abiertas, primero la que vence antes (D7),
// o como lo indicó quien lo registra. Devuelve lo aplicado a cada cuenta y lo
// que sobra (saldo a favor).
func repartir(valor int64, abiertas []db.CuentasAbiertasParaPagoRow, manual *[]Aplicacion) ([]Aplicacion, int64, error) {
	resto := valor
	var res []Aplicacion
	if manual == nil {
		for _, c := range abiertas {
			if resto == 0 {
				break
			}
			m := min(resto, c.Saldo)
			res = append(res, Aplicacion{CuentaID: c.ID, Monto: m})
			resto -= m
		}
		return res, resto, nil
	}
	saldos := map[int64]int64{}
	for _, c := range abiertas {
		saldos[c.ID] = c.Saldo
	}
	usadas := map[int64]bool{}
	for _, a := range *manual {
		saldo, ok := saldos[a.CuentaID]
		switch {
		case !ok:
			return nil, 0, validacion.Nuevo("aplicaciones", "Una de las cuentas no está abierta o no es de este cliente en esta sucursal")
		case usadas[a.CuentaID]:
			return nil, 0, validacion.Nuevo("aplicaciones", "Una cuenta aparece dos veces")
		case a.Monto <= 0 || a.Monto > saldo:
			return nil, 0, validacion.Nuevof("aplicaciones", "El abono a una cuenta debe estar entre $1 y su saldo ($%d)", saldo)
		case a.Monto > resto:
			return nil, 0, validacion.Nuevo("aplicaciones", "Lo aplicado supera el valor del pago")
		}
		usadas[a.CuentaID] = true
		res = append(res, a)
		resto -= a.Monto
	}
	return res, resto, nil
}

// CrearRecibo registra un pago: lo aplica a las cuentas y deja el resto como
// saldo a favor. Numera el recibo con el consecutivo de la sucursal (D8).
func (s *Service) CrearRecibo(ctx context.Context, actor auth.Sesion, in NuevoRecibo, m auth.Meta) (Recibo, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return Recibo{}, err
	}
	suc, err := sucursales.Resolver(ctx, s.q, actor, in.SucursalID)
	if err != nil {
		return Recibo{}, err
	}
	if in.ClienteID <= 0 {
		return Recibo{}, validacion.Nuevo("cliente_id", "Elige la ferretería")
	}
	if in.Valor <= 0 || in.Valor > valorMaximo {
		return Recibo{}, validacion.Nuevo("valor", "Escribe el valor del pago")
	}
	fecha, err := leerFecha(in.Fecha)
	if err != nil {
		return Recibo{}, err
	}
	switch in.Medio {
	case "efectivo":
		if in.CuentaBancariaID != nil {
			return Recibo{}, validacion.Nuevo("cuenta_bancaria_id", "Un pago en efectivo no lleva cuenta bancaria")
		}
	case "transferencia":
		if in.CuentaBancariaID == nil {
			return Recibo{}, validacion.Nuevo("cuenta_bancaria_id", "Elige la cuenta a la que entró la transferencia")
		}
	default:
		return Recibo{}, validacion.Nuevo("medio", "Elige efectivo o transferencia")
	}
	ref, err := validacion.Texto("referencia", in.Referencia, maxReferencia, false)
	if err != nil {
		return Recibo{}, err
	}
	notas, err := validacion.Texto("notas", in.Notas, maxNotas, false)
	if err != nil {
		return Recibo{}, err
	}

	var reciboID int64
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		if err := bloquearCliente(ctx, q, suc, in.ClienteID); err != nil {
			return err
		}
		if err := esCliente(ctx, q, prov, suc, in.ClienteID); err != nil {
			return err
		}
		cuentaBancaria := pgtype.Int8{}
		if in.CuentaBancariaID != nil {
			cb, err := q.CuentaBancariaUsable(ctx, db.CuentaBancariaUsableParams{
				ID: *in.CuentaBancariaID, ProveedorID: prov, SucursalID: pgtype.Int8{Int64: suc, Valid: true},
			})
			if database.NoEncontrado(err) {
				return validacion.Nuevo("cuenta_bancaria_id", "La cuenta bancaria no existe, está inactiva o es de otra sucursal")
			}
			if err != nil {
				return err
			}
			cuentaBancaria = pgtype.Int8{Int64: cb.ID, Valid: true}
		}
		abiertas, err := q.CuentasAbiertasParaPago(ctx, db.CuentasAbiertasParaPagoParams{SucursalID: suc, ClienteID: in.ClienteID})
		if err != nil {
			return err
		}
		aplicaciones, resto, err := repartir(in.Valor, abiertas, in.Aplicaciones)
		if err != nil {
			return err
		}
		numero, err := q.SiguienteConsecutivo(ctx, db.SiguienteConsecutivoParams{SucursalID: suc, Tipo: "recibo_caja"})
		if err != nil {
			return err
		}
		prefijo, err := q.PrefijoRecibo(ctx, suc)
		if err != nil {
			return err
		}
		reciboID, err = q.CrearRecibo(ctx, db.CrearReciboParams{
			ProveedorID: prov, SucursalID: suc, ClienteID: in.ClienteID, Prefijo: prefijo, Numero: numero,
			Fecha: Fecha(fecha), Valor: in.Valor, Medio: in.Medio, CuentaBancariaID: cuentaBancaria,
			Referencia: texto(ref), Notas: texto(notas), CreadoPor: actor.UsuarioID,
		})
		if err != nil {
			return err
		}
		if _, err := caja.Registrar(ctx, q, caja.Movimiento{
			ProveedorID: prov, SucursalID: suc, Medio: in.Medio, CuentaBancariaID: in.CuentaBancariaID, Valor: in.Valor,
			Origen: caja.OrigenRecibo, Fecha: fecha, UsuarioID: actor.UsuarioID, ReciboID: &reciboID,
		}); err != nil {
			return err
		}
		recibo := pgtype.Int8{Int64: reciboID, Valid: true}
		for _, a := range aplicaciones {
			if err := q.CrearMovimientoCartera(ctx, db.CrearMovimientoCarteraParams{
				CuentaID: a.CuentaID, Tipo: "abono", Monto: -a.Monto, ReciboID: recibo,
				CreadoPor: pgtype.Int8{Int64: actor.UsuarioID, Valid: true},
			}); err != nil {
				return err
			}
		}
		if resto > 0 {
			tipo := "excedente"
			if len(aplicaciones) == 0 {
				tipo = "anticipo"
			}
			if err := q.CrearMovimientoSaldoFavor(ctx, db.CrearMovimientoSaldoFavorParams{
				ProveedorID: prov, SucursalID: suc, ClienteID: in.ClienteID, Tipo: tipo, Monto: resto, ReciboID: recibo,
				Nota: texto(fmt.Sprintf("%s-%04d", prefijo, numero)), CreadoPor: pgtype.Int8{Int64: actor.UsuarioID, Valid: true},
			}); err != nil {
				return err
			}
		}
		s.evento(ctx, q, actor, auditoria.ReciboCreado, "recibo_caja", reciboID, m, map[string]any{
			"numero": fmt.Sprintf("%s-%04d", prefijo, numero), "valor": in.Valor, "aplicado": in.Valor - resto,
			"saldo_a_favor": resto, "cuentas": len(aplicaciones),
		})
		return nil
	})
	if err != nil {
		return Recibo{}, err
	}
	return s.ObtenerRecibo(ctx, actor, reciboID)
}

// AnularRecibo revierte un recibo: devuelve el saldo a las cuentas y quita el
// saldo a favor que dejó. Si ese saldo a favor ya se usó o se devolvió, no se
// puede anular (hay que deshacer eso primero). Conserva su número.
func (s *Service) AnularRecibo(ctx context.Context, actor auth.Sesion, id int64, motivo string, m auth.Meta) (Recibo, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return Recibo{}, err
	}
	motivo, err = validacion.Texto("motivo", motivo, maxMotivo, true)
	if err != nil {
		return Recibo{}, validacion.Nuevo("motivo", "Escribe por qué anulas el recibo")
	}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		r, err := q.ReciboParaAnular(ctx, id)
		if database.NoEncontrado(err) || (err == nil && r.ProveedorID != prov) {
			return auth.ErrNoEncontrado
		}
		if err != nil {
			return err
		}
		if _, err := actor.SucursalesVisibles(&r.SucursalID); err != nil {
			return auth.ErrNoEncontrado
		}
		if err := bloquearCliente(ctx, q, r.SucursalID, r.ClienteID); err != nil {
			return err
		}
		if r.AnuladoEn.Valid {
			return ErrReciboAnulado
		}
		favorDelRecibo, err := q.SaldoFavorDeRecibo(ctx, pgtype.Int8{Int64: id, Valid: true})
		if err != nil {
			return err
		}
		if favorDelRecibo > 0 {
			disponible, err := q.SaldoAFavor(ctx, db.SaldoAFavorParams{SucursalID: r.SucursalID, ClienteID: r.ClienteID})
			if err != nil {
				return err
			}
			if disponible < favorDelRecibo {
				return ErrFavorUsado
			}
		}
		movs, err := q.MovimientosDeRecibo(ctx, pgtype.Int8{Int64: id, Valid: true})
		if err != nil {
			return err
		}
		usuario := pgtype.Int8{Int64: actor.UsuarioID, Valid: true}
		recibo := pgtype.Int8{Int64: id, Valid: true}
		for _, mv := range movs {
			if mv.Tipo != "abono" {
				continue
			}
			if err := q.CrearMovimientoCartera(ctx, db.CrearMovimientoCarteraParams{
				CuentaID: mv.CuentaID, Tipo: "reversion_abono", Monto: -mv.Monto, ReciboID: recibo, CreadoPor: usuario,
			}); err != nil {
				return err
			}
		}
		if favorDelRecibo > 0 {
			if err := q.CrearMovimientoSaldoFavor(ctx, db.CrearMovimientoSaldoFavorParams{
				ProveedorID: r.ProveedorID, SucursalID: r.SucursalID, ClienteID: r.ClienteID, Tipo: "reversion",
				Monto: -favorDelRecibo, ReciboID: recibo, Nota: texto("Recibo anulado: " + motivo), CreadoPor: usuario,
			}); err != nil {
				return err
			}
		}
		if conCaja, err := q.ReciboTieneMovimientoCaja(ctx, recibo); err != nil {
			return err
		} else if conCaja {
			var cuenta *int64
			if r.CuentaBancariaID.Valid {
				cuenta = &r.CuentaBancariaID.Int64
			}
			if _, err := caja.Registrar(ctx, q, caja.Movimiento{
				ProveedorID: r.ProveedorID, SucursalID: r.SucursalID, Medio: r.Medio, CuentaBancariaID: cuenta, Valor: -r.Valor,
				Origen: caja.OrigenAnulacionRecibo, Fecha: Hoy(), UsuarioID: actor.UsuarioID, ReciboID: &id,
			}); err != nil {
				return err
			}
		}
		if err := q.AnularRecibo(ctx, db.AnularReciboParams{ID: id, UsuarioID: usuario, Motivo: texto(motivo)}); err != nil {
			return err
		}
		s.evento(ctx, q, actor, auditoria.ReciboAnulado, "recibo_caja", id, m, map[string]any{
			"numero": fmt.Sprintf("%s-%04d", r.Prefijo, r.Numero), "valor": r.Valor, "motivo": motivo,
		})
		return nil
	})
	if err != nil {
		return Recibo{}, err
	}
	return s.ObtenerRecibo(ctx, actor, id)
}

// AnularCuenta: solo una cuenta sin abonos ni aplicaciones vigentes (su saldo
// es su total). Por ejemplo, un pedido confirmado a crédito por error.
func (s *Service) AnularCuenta(ctx context.Context, actor auth.Sesion, id int64, motivo string, m auth.Meta) error {
	prov, err := cuentaDe(actor)
	if err != nil {
		return err
	}
	motivo, err = validacion.Texto("motivo", motivo, maxMotivo, true)
	if err != nil {
		return validacion.Nuevo("motivo", "Escribe por qué anulas la cuenta")
	}
	return database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		c, err := q.CuentaParaCambio(ctx, id)
		if database.NoEncontrado(err) || (err == nil && c.ProveedorID != prov) {
			return auth.ErrNoEncontrado
		}
		if err != nil {
			return err
		}
		if _, err := actor.SucursalesVisibles(&c.SucursalID); err != nil {
			return auth.ErrNoEncontrado
		}
		if err := bloquearCliente(ctx, q, c.SucursalID, c.ClienteID); err != nil {
			return err
		}
		// Releída ya con el bloqueo: un pago simultáneo pudo entrar antes.
		if c, err = q.CuentaParaCambio(ctx, id); err != nil {
			return err
		}
		if c.AnuladaEn.Valid {
			return validacion.Nuevo("cuenta", "La cuenta ya está anulada")
		}
		if c.Saldo != c.Total {
			return ErrCuentaConAbonos
		}
		if err := q.AnularCuenta(ctx, db.AnularCuentaParams{
			ID: id, UsuarioID: pgtype.Int8{Int64: actor.UsuarioID, Valid: true}, Motivo: texto(motivo),
		}); err != nil {
			return err
		}
		s.evento(ctx, q, actor, auditoria.CuentaAnulada, "cuenta_por_cobrar", id, m, map[string]any{"total": c.Total, "motivo": motivo})
		return nil
	})
}

// ---------------------------------------------------------------------------
// Saldo a favor
// ---------------------------------------------------------------------------

type DatosAplicarFavor struct {
	CuentaID int64  `json:"cuenta_id"`
	Monto    *int64 `json:"monto"` // sin él, lo que alcance
}

// AplicarSaldoFavor usa el saldo a favor del cliente para abonar a una cuenta.
func (s *Service) AplicarSaldoFavor(ctx context.Context, actor auth.Sesion, in DatosAplicarFavor, m auth.Meta) error {
	prov, err := cuentaDe(actor)
	if err != nil {
		return err
	}
	return database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		c, err := q.CuentaParaCambio(ctx, in.CuentaID)
		if database.NoEncontrado(err) || (err == nil && c.ProveedorID != prov) {
			return auth.ErrNoEncontrado
		}
		if err != nil {
			return err
		}
		if _, err := actor.SucursalesVisibles(&c.SucursalID); err != nil {
			return auth.ErrNoEncontrado
		}
		if err := bloquearCliente(ctx, q, c.SucursalID, c.ClienteID); err != nil {
			return err
		}
		if c, err = q.CuentaParaCambio(ctx, in.CuentaID); err != nil {
			return err
		}
		if c.AnuladaEn.Valid || c.Saldo <= 0 {
			return validacion.Nuevo("cuenta_id", "La cuenta no tiene saldo pendiente")
		}
		disponible, err := q.SaldoAFavor(ctx, db.SaldoAFavorParams{SucursalID: c.SucursalID, ClienteID: c.ClienteID})
		if err != nil {
			return err
		}
		monto := min(disponible, c.Saldo)
		if in.Monto != nil {
			monto = *in.Monto
		}
		switch {
		case disponible <= 0:
			return validacion.Nuevo("monto", "El cliente no tiene saldo a favor en esta sucursal")
		case monto <= 0 || monto > disponible || monto > c.Saldo:
			return validacion.Nuevof("monto", "El monto debe estar entre $1 y $%d", min(disponible, c.Saldo))
		}
		usuario := pgtype.Int8{Int64: actor.UsuarioID, Valid: true}
		if err := q.CrearMovimientoCartera(ctx, db.CrearMovimientoCarteraParams{
			CuentaID: c.ID, Tipo: "aplicacion_saldo_favor", Monto: -monto, CreadoPor: usuario,
		}); err != nil {
			return err
		}
		if err := q.CrearMovimientoSaldoFavor(ctx, db.CrearMovimientoSaldoFavorParams{
			ProveedorID: c.ProveedorID, SucursalID: c.SucursalID, ClienteID: c.ClienteID, Tipo: "aplicacion",
			Monto: -monto, CuentaID: pgtype.Int8{Int64: c.ID, Valid: true}, CreadoPor: usuario,
		}); err != nil {
			return err
		}
		s.evento(ctx, q, actor, auditoria.SaldoFavorAplicado, "cuenta_por_cobrar", c.ID, m, map[string]any{"monto": monto})
		return nil
	})
}

type DatosDevolverFavor struct {
	SucursalID *int64 `json:"sucursal_id"`
	ClienteID  int64  `json:"cliente_id"`
	Monto      int64  `json:"monto"`
	Medio      string `json:"medio"` // efectivo | transferencia
	Referencia string `json:"referencia"`
	Motivo     string `json:"motivo"`
	// Por transferencia: de qué cuenta sale. En efectivo sale de la caja abierta.
	CuentaBancariaID *int64 `json:"cuenta_bancaria_id"`
}

// DevolverSaldoFavor registra que se le devolvió dinero al cliente: baja el
// saldo a favor y el dinero sale de la caja o de la cuenta bancaria.
func (s *Service) DevolverSaldoFavor(ctx context.Context, actor auth.Sesion, in DatosDevolverFavor, m auth.Meta) error {
	prov, err := cuentaDe(actor)
	if err != nil {
		return err
	}
	suc, err := sucursales.Resolver(ctx, s.q, actor, in.SucursalID)
	if err != nil {
		return err
	}
	if in.Medio != "efectivo" && in.Medio != "transferencia" {
		return validacion.Nuevo("medio", "Elige efectivo o transferencia")
	}
	ref, err := validacion.Texto("referencia", in.Referencia, maxReferencia, false)
	if err != nil {
		return err
	}
	motivo, err := validacion.Texto("motivo", in.Motivo, maxMotivo, true)
	if err != nil {
		return validacion.Nuevo("motivo", "Escribe el motivo de la devolución")
	}
	return database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		if err := bloquearCliente(ctx, q, suc, in.ClienteID); err != nil {
			return err
		}
		if err := esCliente(ctx, q, prov, suc, in.ClienteID); err != nil {
			return err
		}
		disponible, err := q.SaldoAFavor(ctx, db.SaldoAFavorParams{SucursalID: suc, ClienteID: in.ClienteID})
		if err != nil {
			return err
		}
		if in.Monto <= 0 || in.Monto > disponible {
			return validacion.Nuevof("monto", "El monto debe estar entre $1 y el saldo a favor ($%d)", max(disponible, 0))
		}
		nota := strings.Join(strings.Fields(strings.Join([]string{"Devolución en " + in.Medio, ref, motivo}, " · ")), " ")
		movID, err := q.DevolverSaldoFavorMovimiento(ctx, db.DevolverSaldoFavorMovimientoParams{
			ProveedorID: prov, SucursalID: suc, ClienteID: in.ClienteID, Monto: -in.Monto,
			Nota: texto(nota), CreadoPor: pgtype.Int8{Int64: actor.UsuarioID, Valid: true},
		})
		if err != nil {
			return err
		}
		// El dinero sale de la caja (efectivo, del turno abierto) o de la cuenta.
		if _, err := caja.Registrar(ctx, q, caja.Movimiento{
			ProveedorID: prov, SucursalID: suc, Medio: in.Medio, CuentaBancariaID: in.CuentaBancariaID, Valor: -in.Monto,
			Origen: caja.OrigenDevolucionSaldoFavor, Fecha: Hoy(), UsuarioID: actor.UsuarioID, SaldoFavorID: &movID,
		}); err != nil {
			return err
		}
		s.evento(ctx, q, actor, auditoria.SaldoFavorDevuelto, "cliente", in.ClienteID, m, map[string]any{
			"sucursal_id": suc, "monto": in.Monto, "medio": in.Medio, "motivo": motivo,
		})
		return nil
	})
}

// ---------------------------------------------------------------------------
// Cuentas bancarias
// ---------------------------------------------------------------------------

type CuentaBancaria struct {
	ID         int64   `json:"id"`
	SucursalID *int64  `json:"sucursal_id"` // null = de toda la cuenta
	Sucursal   *string `json:"sucursal"`
	Banco      string  `json:"banco"`
	Tipo       string  `json:"tipo"`
	// Completo solo para quien administra las sucursales; para los demás, "****1234".
	Numero  string `json:"numero"`
	Titular string `json:"titular"`
	Activa  bool   `json:"activa"`
}

func (s *Service) CuentasBancarias(ctx context.Context, actor auth.Sesion) ([]CuentaBancaria, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return nil, err
	}
	filas, err := s.q.ListarCuentasBancarias(ctx, prov)
	if err != nil {
		return nil, err
	}
	completo := actor.Puede(auth.PermSucursalesAdministrar)
	res := make([]CuentaBancaria, 0, len(filas))
	for _, f := range filas {
		c := CuentaBancaria{ID: f.ID, Banco: f.Banco, Tipo: f.Tipo, Numero: f.Numero, Titular: f.Titular, Activa: f.Activa}
		if f.SucursalID.Valid {
			// Las de otra sucursal no le sirven a quien no la ve.
			if _, err := actor.SucursalesVisibles(&f.SucursalID.Int64); err != nil {
				continue
			}
			c.SucursalID, c.Sucursal = &f.SucursalID.Int64, &f.SucursalNombre.String
		}
		if !completo {
			c.Numero = Enmascarar(c.Numero)
		}
		res = append(res, c)
	}
	return res, nil
}

type DatosCuentaBancaria struct {
	SucursalID *int64 `json:"sucursal_id"`
	Banco      string `json:"banco"`
	Tipo       string `json:"tipo"`
	Numero     string `json:"numero"`
	Titular    string `json:"titular"`
	Activa     *bool  `json:"activa"` // solo al editar; sin él, activa
}

func (s *Service) limpiarCuentaBancaria(ctx context.Context, actor auth.Sesion, in *DatosCuentaBancaria) error {
	var err error
	if in.Banco, err = validacion.Texto("banco", in.Banco, maxBanco, true); err != nil {
		return err
	}
	if in.Titular, err = validacion.Texto("titular", in.Titular, maxTitular, true); err != nil {
		return err
	}
	if in.Tipo != "ahorros" && in.Tipo != "corriente" {
		return validacion.Nuevo("tipo", "Elige ahorros o corriente")
	}
	in.Numero = strings.Map(func(r rune) rune {
		if r == ' ' || r == '-' || r == '.' {
			return -1
		}
		return r
	}, in.Numero)
	if len(in.Numero) < 4 || len(in.Numero) > 20 || strings.Trim(in.Numero, "0123456789") != "" {
		return validacion.Nuevo("numero", "Escribe el número de la cuenta (solo dígitos, entre 4 y 20)")
	}
	if in.SucursalID != nil {
		if _, err := sucursales.Resolver(ctx, s.q, actor, in.SucursalID); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) CrearCuentaBancaria(ctx context.Context, actor auth.Sesion, in DatosCuentaBancaria, m auth.Meta) (int64, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return 0, err
	}
	if err := s.limpiarCuentaBancaria(ctx, actor, &in); err != nil {
		return 0, err
	}
	var id int64
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		id, err = q.CrearCuentaBancaria(ctx, db.CrearCuentaBancariaParams{
			ProveedorID: prov, SucursalID: pgInt8(in.SucursalID), Banco: in.Banco, Tipo: in.Tipo,
			Numero: in.Numero, Titular: in.Titular,
		})
		if r, ok := database.ViolacionUnica(err); ok && r == "cuentas_bancarias_proveedor_id_banco_numero_key" {
			return validacion.Nuevo("numero", "Esa cuenta ya está registrada")
		}
		if err != nil {
			return err
		}
		s.evento(ctx, q, actor, auditoria.CuentaBancaria, "cuenta_bancaria", id, m, map[string]any{"banco": in.Banco, "numero": Enmascarar(in.Numero)})
		return nil
	})
	return id, err
}

func (s *Service) EditarCuentaBancaria(ctx context.Context, actor auth.Sesion, id int64, in DatosCuentaBancaria, m auth.Meta) error {
	prov, err := cuentaDe(actor)
	if err != nil {
		return err
	}
	if err := s.limpiarCuentaBancaria(ctx, actor, &in); err != nil {
		return err
	}
	activa := in.Activa == nil || *in.Activa
	return database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		n, err := q.EditarCuentaBancaria(ctx, db.EditarCuentaBancariaParams{
			ID: id, ProveedorID: prov, SucursalID: pgInt8(in.SucursalID), Banco: in.Banco, Tipo: in.Tipo,
			Numero: in.Numero, Titular: in.Titular, Activa: activa,
		})
		if r, ok := database.ViolacionUnica(err); ok && r == "cuentas_bancarias_proveedor_id_banco_numero_key" {
			return validacion.Nuevo("numero", "Esa cuenta ya está registrada")
		}
		if err != nil {
			return err
		}
		if n == 0 {
			return auth.ErrNoEncontrado
		}
		s.evento(ctx, q, actor, auditoria.CuentaBancaria, "cuenta_bancaria", id, m, map[string]any{
			"banco": in.Banco, "numero": Enmascarar(in.Numero), "activa": activa,
		})
		return nil
	})
}

func pgInt8(v *int64) pgtype.Int8 {
	if v == nil {
		return pgtype.Int8{}
	}
	return pgtype.Int8{Int64: *v, Valid: true}
}
