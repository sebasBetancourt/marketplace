package cartera

// Lecturas de cartera: resumen por cliente con edades, estado de cuenta,
// recibo para imprimir y recibo de pago final. Las del panel filtran por la
// cuenta de la sesión y sus sucursales visibles; el estado de cuenta de la
// tienda (paso 7) usa el mismo armado con la ferretería de la sesión.

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/documento"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

// alcance: la cuenta de la sesión (o todas, superadmin) y sus sucursales visibles.
func alcance(actor auth.Sesion, pedida *int64) (pgtype.Int8, []int64, error) {
	prov := pgtype.Int8{}
	if actor.ProveedorID != nil {
		prov = pgtype.Int8{Int64: *actor.ProveedorID, Valid: true}
	} else if actor.Rol != db.RolUsuarioSuperadmin {
		return prov, nil, auth.ErrNoEncontrado
	}
	sucs, err := actor.SucursalesVisibles(pedida)
	if err != nil {
		return prov, nil, auth.ErrNoEncontrado
	}
	return prov, sucs, nil
}

func ptrFecha(d pgtype.Date) *time.Time {
	if !d.Valid {
		return nil
	}
	return &d.Time
}

func ptrTexto(t pgtype.Text) *string {
	if !t.Valid {
		return nil
	}
	return &t.String
}

func documentoDe(tipo, nit pgtype.Text, dv pgtype.Int2) *string {
	if !nit.Valid {
		return nil
	}
	d := documento.Documento{Tipo: documento.Tipo(tipo.String), Numero: nit.String}
	if dv.Valid {
		v := int(dv.Int16)
		d.DV = &v
	}
	t := d.Texto()
	return &t
}

func NumeroRecibo(prefijo string, numero int32) string {
	return fmt.Sprintf("%s-%04d", prefijo, numero)
}

// ---------------------------------------------------------------------------
// Resumen
// ---------------------------------------------------------------------------

type Edades struct {
	PorEntregar int64 `json:"por_entregar"`
	AlDia       int64 `json:"al_dia"`
	D1a30       int64 `json:"d1_30"`
	D31a60      int64 `json:"d31_60"`
	D61a90      int64 `json:"d61_90"`
	Mas90       int64 `json:"mas_90"`
}

func (e Edades) Vencido() int64 { return e.D1a30 + e.D31a60 + e.D61a90 + e.Mas90 }
func (e Edades) Saldo() int64   { return e.PorEntregar + e.AlDia + e.Vencido() }

type FilaCartera struct {
	ClienteID    int64      `json:"cliente_id"`
	RazonSocial  string     `json:"razon_social"`
	Documento    *string    `json:"documento"`
	Edades       Edades     `json:"edades"`
	Saldo        int64      `json:"saldo"`
	Vencido      int64      `json:"vencido"`
	VencidaDesde *time.Time `json:"vencida_desde"` // la cuenta vencida más antigua
	SaldoFavor   int64      `json:"saldo_favor"`
}

type ResumenCartera struct {
	Filas   []FilaCartera `json:"filas"`
	Totales struct {
		Edades
		Saldo        int64 `json:"saldo"`
		Vencido      int64 `json:"vencido"`
		SaldoFavor   int64 `json:"saldo_favor"`
		RecaudadoMes int64 `json:"recaudado_mes"`
	} `json:"totales"`
}

type FiltroCartera struct {
	SucursalID *int64
	Busqueda   string
	Filtro     string // "" | vencidos | saldo_favor
}

func (s *Service) Resumen(ctx context.Context, actor auth.Sesion, f FiltroCartera) (ResumenCartera, error) {
	prov, sucs, err := alcance(actor, f.SucursalID)
	if err != nil {
		return ResumenCartera{}, err
	}
	q, err := validacion.Texto("q", f.Busqueda, 100, false)
	if err != nil {
		return ResumenCartera{}, err
	}
	hoy := Hoy()
	filas, err := s.q.ResumenCartera(ctx, db.ResumenCarteraParams{
		ProveedorID: prov, SucursalIds: sucs, Hoy: Fecha(hoy),
		Busqueda: pgtype.Text{String: validacion.EscaparLike(q), Valid: q != ""},
	})
	if err != nil {
		return ResumenCartera{}, err
	}
	res := ResumenCartera{Filas: []FilaCartera{}}
	for _, r := range filas {
		e := Edades{PorEntregar: r.PorEntregar, AlDia: r.AlDia, D1a30: r.D130, D31a60: r.D3160, D61a90: r.D6190, Mas90: r.D90Mas}
		fila := FilaCartera{
			ClienteID: r.ClienteID, RazonSocial: r.RazonSocial, Documento: documentoDe(r.TipoDocumento, r.Nit, r.Dv),
			Edades: e, Saldo: e.Saldo(), Vencido: e.Vencido(), VencidaDesde: ptrFecha(r.VencidaDesde), SaldoFavor: r.SaldoFavor,
		}
		if (f.Filtro == "vencidos" && fila.Vencido == 0) || (f.Filtro == "saldo_favor" && fila.SaldoFavor <= 0) {
			continue
		}
		res.Filas = append(res.Filas, fila)
		t := &res.Totales
		t.PorEntregar += e.PorEntregar
		t.AlDia += e.AlDia
		t.D1a30 += e.D1a30
		t.D31a60 += e.D31a60
		t.D61a90 += e.D61a90
		t.Mas90 += e.Mas90
		t.SaldoFavor += fila.SaldoFavor
	}
	res.Totales.Saldo, res.Totales.Vencido = res.Totales.Edades.Saldo(), res.Totales.Edades.Vencido()
	inicioMes := time.Date(hoy.Year(), hoy.Month(), 1, 0, 0, 0, 0, time.UTC)
	res.Totales.RecaudadoMes, err = s.q.Recaudado(ctx, db.RecaudadoParams{
		Desde: Fecha(inicioMes), Hasta: Fecha(hoy), ProveedorID: prov, SucursalIds: sucs,
	})
	return res, err
}

// ---------------------------------------------------------------------------
// Estado de cuenta
// ---------------------------------------------------------------------------

type CuentaEstado struct {
	ID              int64      `json:"id"`
	Origen          string     `json:"origen"` // pedido | saldo_inicial
	PedidoID        *int64     `json:"pedido_id"`
	SubpedidoID     *int64     `json:"subpedido_id"`
	NumeroExterno   *string    `json:"numero_externo"`
	Fecha           time.Time  `json:"fecha"`
	PlazoDias       *int32     `json:"plazo_dias"`
	EntregadoEn     *time.Time `json:"entregado_en"`
	VenceEn         *time.Time `json:"vence_en"`
	Total           int64      `json:"total"`
	Saldo           int64      `json:"saldo"`
	Estado          string     `json:"estado"`
	MotivoAnulacion *string    `json:"motivo_anulacion"`
	// Fase 10: el bono ganado con el pedido que se pierde si no se paga a tiempo
	// (desde 5 días antes) y, solo en el panel, los intereses por aprobar.
	BonoEnRiesgo     *BonoEnRiesgo     `json:"bono_en_riesgo"`
	InteresPropuesto *InteresPropuesto `json:"interes_propuesto,omitempty"`
}

type BonoEnRiesgo struct {
	Valor       int64     `json:"valor"`
	FechaLimite time.Time `json:"fecha_limite"` // último día para pagar sin perderlo
}

type InteresPropuesto struct {
	Valor int64     `json:"valor"`
	Desde time.Time `json:"desde"`
	Hasta time.Time `json:"hasta"`
}

type ReciboEstado struct {
	ID              int64     `json:"id"`
	Numero          string    `json:"numero"`
	Fecha           time.Time `json:"fecha"`
	Valor           int64     `json:"valor"`
	Medio           string    `json:"medio"`
	Cuenta          *string   `json:"cuenta"` // "Bancolombia ****1234"
	Referencia      *string   `json:"referencia"`
	Anulado         bool      `json:"anulado"`
	MotivoAnulacion *string   `json:"motivo_anulacion"`
}

type MovimientoFavor struct {
	ID       int64     `json:"id"`
	Tipo     string    `json:"tipo"`
	Monto    int64     `json:"monto"`
	ReciboID *int64    `json:"recibo_id"`
	CuentaID *int64    `json:"cuenta_id"`
	Nota     *string   `json:"nota"`
	CreadoEn time.Time `json:"creado_en"`
}

type EstadoSucursal struct {
	SucursalID int64             `json:"sucursal_id"`
	Sucursal   string            `json:"sucursal"`
	WhatsApp   *string           `json:"whatsapp"`
	FormaPago  string            `json:"forma_pago"`
	PlazoDias  *int32            `json:"plazo_dias"`
	Cupo       Cupo              `json:"cupo"`
	Edades     Edades            `json:"edades"`
	Saldo      int64             `json:"saldo"`
	Vencido    int64             `json:"vencido"`
	SaldoFavor int64             `json:"saldo_favor"`
	Cuentas    []CuentaEstado    `json:"cuentas"`
	Recibos    []ReciboEstado    `json:"recibos"`
	Favor      []MovimientoFavor `json:"movimientos_saldo_favor"`
}

type EstadoCuentaCliente struct {
	ClienteID   int64            `json:"cliente_id"`
	RazonSocial string           `json:"razon_social"`
	Documento   *string          `json:"documento"`
	Fecha       time.Time        `json:"fecha"` // hoy, en Colombia
	Sucursales  []EstadoSucursal `json:"sucursales"`
}

// EstadoCuenta (panel): de un cliente en las sucursales visibles (o la elegida).
func (s *Service) EstadoCuenta(ctx context.Context, actor auth.Sesion, clienteID int64, sucursal *int64) (EstadoCuentaCliente, error) {
	prov, sucs, err := alcance(actor, sucursal)
	if err != nil {
		return EstadoCuentaCliente{}, err
	}
	ok, err := s.q.ClienteEnSucursales(ctx, db.ClienteEnSucursalesParams{ClienteID: clienteID, ProveedorID: prov, SucursalIds: sucs})
	if err != nil {
		return EstadoCuentaCliente{}, err
	}
	if !ok {
		return EstadoCuentaCliente{}, auth.ErrNoEncontrado
	}
	return s.armarEstado(ctx, clienteID, prov, sucs)
}

// EstadoCuentaDeCliente (tienda, paso 7): el de la ferretería con todas las sucursales.
func (s *Service) EstadoCuentaDeCliente(ctx context.Context, clienteID int64) (EstadoCuentaCliente, error) {
	return s.armarEstado(ctx, clienteID, pgtype.Int8{}, nil)
}

func (s *Service) armarEstado(ctx context.Context, clienteID int64, prov pgtype.Int8, sucs []int64) (EstadoCuentaCliente, error) {
	cl, err := s.q.DatosCliente(ctx, clienteID)
	if database.NoEncontrado(err) {
		return EstadoCuentaCliente{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return EstadoCuentaCliente{}, err
	}
	hoy := Hoy()
	res := EstadoCuentaCliente{
		ClienteID: cl.ID, RazonSocial: cl.RazonSocial, Documento: documentoDe(cl.TipoDocumento, cl.Nit, cl.Dv),
		Fecha: hoy, Sucursales: []EstadoSucursal{},
	}
	filas, err := s.q.SucursalesDeEstadoCuenta(ctx, db.SucursalesDeEstadoCuentaParams{ClienteID: clienteID, ProveedorID: prov, SucursalIds: sucs})
	if err != nil || len(filas) == 0 {
		return res, err
	}
	ids := make([]int64, len(filas))
	pos := map[int64]int{}
	for i, f := range filas {
		ids[i], pos[f.ID] = f.ID, i
		e := EstadoSucursal{
			SucursalID: f.ID, Sucursal: f.Nombre, WhatsApp: ptrTexto(f.Whatsapp), FormaPago: f.FormaPago,
			Cuentas: []CuentaEstado{}, Recibos: []ReciboEstado{}, Favor: []MovimientoFavor{},
		}
		if f.PlazoDias.Valid {
			e.PlazoDias = &f.PlazoDias.Int32
		}
		if f.Cupo.Valid {
			e.Cupo.Limite = &f.Cupo.Int64
		}
		res.Sucursales = append(res.Sucursales, e)
	}
	cuentas, err := s.q.CuentasDeCliente(ctx, db.CuentasDeClienteParams{ClienteID: clienteID, SucursalIds: ids})
	if err != nil {
		return res, err
	}
	for _, c := range cuentas {
		e := &res.Sucursales[pos[c.SucursalID]]
		ce := CuentaEstado{
			ID: c.ID, Origen: c.Origen, NumeroExterno: ptrTexto(c.NumeroExterno), Fecha: c.Fecha.Time,
			EntregadoEn: ptrFecha(c.EntregadoEn), VenceEn: ptrFecha(c.VenceEn), Total: c.Total, Saldo: c.Saldo,
			MotivoAnulacion: ptrTexto(c.MotivoAnulacion),
		}
		if c.PedidoID.Valid {
			ce.PedidoID = &c.PedidoID.Int64
		}
		if c.PedidoProveedorID.Valid {
			ce.SubpedidoID = &c.PedidoProveedorID.Int64
		}
		if c.PlazoDias.Valid {
			ce.PlazoDias = &c.PlazoDias.Int32
		}
		ce.Estado = EstadoCuenta(c.AnuladaEn.Valid, c.Saldo, ce.VenceEn, hoy)
		e.Cuentas = append(e.Cuentas, ce)
		if c.AnuladaEn.Valid || c.Saldo <= 0 {
			continue
		}
		switch ce.Estado {
		case "por_entregar":
			e.Edades.PorEntregar += c.Saldo
		case "al_dia":
			e.Edades.AlDia += c.Saldo
		default: // vencida
			dias := int(hoy.Sub(*ce.VenceEn).Hours() / 24)
			switch {
			case dias <= 30:
				e.Edades.D1a30 += c.Saldo
			case dias <= 60:
				e.Edades.D31a60 += c.Saldo
			case dias <= 90:
				e.Edades.D61a90 += c.Saldo
			default:
				e.Edades.Mas90 += c.Saldo
			}
		}
	}
	if err := s.avisosMora(ctx, &res, clienteID, ids, pos, prov.Valid, hoy); err != nil {
		return res, err
	}
	recibos, err := s.q.RecibosDeCliente(ctx, db.RecibosDeClienteParams{ClienteID: clienteID, SucursalIds: ids})
	if err != nil {
		return res, err
	}
	for _, r := range recibos {
		e := &res.Sucursales[pos[r.SucursalID]]
		re := ReciboEstado{
			ID: r.ID, Numero: NumeroRecibo(r.Prefijo, r.Numero), Fecha: r.Fecha.Time, Valor: r.Valor, Medio: r.Medio,
			Referencia: ptrTexto(r.Referencia), Anulado: r.AnuladoEn.Valid, MotivoAnulacion: ptrTexto(r.MotivoAnulacion),
		}
		if r.Banco.Valid {
			c := r.Banco.String + " " + Enmascarar(r.CuentaNumero.String)
			re.Cuenta = &c
		}
		e.Recibos = append(e.Recibos, re)
	}
	favor, err := s.q.MovimientosSaldoFavorDeCliente(ctx, db.MovimientosSaldoFavorDeClienteParams{ClienteID: clienteID, SucursalIds: ids})
	if err != nil {
		return res, err
	}
	for _, f := range favor {
		e := &res.Sucursales[pos[f.SucursalID]]
		mf := MovimientoFavor{ID: f.ID, Tipo: f.Tipo, Monto: f.Monto, Nota: ptrTexto(f.Nota), CreadoEn: f.CreadoEn.Time}
		if f.ReciboID.Valid {
			mf.ReciboID = &f.ReciboID.Int64
		}
		if f.CuentaID.Valid {
			mf.CuentaID = &f.CuentaID.Int64
		}
		e.Favor = append(e.Favor, mf)
		e.SaldoFavor += f.Monto
	}
	for i := range res.Sucursales {
		e := &res.Sucursales[i]
		e.Saldo, e.Vencido = e.Edades.Saldo(), e.Edades.Vencido()
		e.Cupo.Usado = e.Saldo
		if e.Cupo.Limite != nil {
			d := *e.Cupo.Limite - e.Saldo
			e.Cupo.Disponible = &d
		}
	}
	return res, nil
}

// ---------------------------------------------------------------------------
// Recibo y pago final (para imprimir)
// ---------------------------------------------------------------------------

type AplicacionRecibo struct {
	CuentaID      int64   `json:"cuenta_id"`
	PedidoID      *int64  `json:"pedido_id"`
	NumeroExterno *string `json:"numero_externo"`
	Monto         int64   `json:"monto"`
	SaldoAntes    int64   `json:"saldo_antes"`
	SaldoDespues  int64   `json:"saldo_despues"`
}

type Recibo struct {
	ID              int64              `json:"id"`
	Numero          string             `json:"numero"`
	SucursalID      int64              `json:"sucursal_id"`
	Sucursal        string             `json:"sucursal"`
	ClienteID       int64              `json:"cliente_id"`
	RazonSocial     string             `json:"razon_social"`
	Documento       *string            `json:"documento"`
	Fecha           time.Time          `json:"fecha"`
	Valor           int64              `json:"valor"`
	Medio           string             `json:"medio"`
	Cuenta          *string            `json:"cuenta"`
	Referencia      *string            `json:"referencia"`
	Notas           *string            `json:"notas"`
	Aplicaciones    []AplicacionRecibo `json:"aplicaciones"`
	SaldoAFavor     int64              `json:"saldo_a_favor"` // lo que quedó a favor con este recibo
	Anulado         bool               `json:"anulado"`
	MotivoAnulacion *string            `json:"motivo_anulacion"`
	CreadoPor       string             `json:"creado_por"`
	CreadoEn        time.Time          `json:"creado_en"`
}

func (s *Service) ObtenerRecibo(ctx context.Context, actor auth.Sesion, id int64) (Recibo, error) {
	r, err := s.q.ObtenerRecibo(ctx, id)
	if database.NoEncontrado(err) {
		return Recibo{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return Recibo{}, err
	}
	prov, _, err := alcance(actor, nil)
	if err != nil || (prov.Valid && r.ProveedorID != prov.Int64) {
		return Recibo{}, auth.ErrNoEncontrado
	}
	if _, err := actor.SucursalesVisibles(&r.SucursalID); err != nil {
		return Recibo{}, auth.ErrNoEncontrado
	}
	res := Recibo{
		ID: r.ID, Numero: NumeroRecibo(r.Prefijo, r.Numero), SucursalID: r.SucursalID, Sucursal: r.SucursalNombre,
		ClienteID: r.ClienteID, RazonSocial: r.RazonSocial, Documento: documentoDe(r.TipoDocumento, r.Nit, r.Dv),
		Fecha: r.Fecha.Time, Valor: r.Valor, Medio: r.Medio, Referencia: ptrTexto(r.Referencia), Notas: ptrTexto(r.Notas),
		Anulado: r.AnuladoEn.Valid, MotivoAnulacion: ptrTexto(r.MotivoAnulacion), CreadoPor: r.CreadoPorNombre,
		CreadoEn: r.CreadoEn.Time, Aplicaciones: []AplicacionRecibo{},
	}
	if r.Banco.Valid {
		c := r.Banco.String + " " + r.CuentaTipo.String + " " + Enmascarar(r.CuentaNumero.String)
		res.Cuenta = &c
	}
	apl, err := s.q.AplicacionesDeRecibo(ctx, pgtype.Int8{Int64: id, Valid: true})
	if err != nil {
		return Recibo{}, err
	}
	aplicado := int64(0)
	for _, a := range apl {
		ar := AplicacionRecibo{
			CuentaID: a.CuentaID, NumeroExterno: ptrTexto(a.NumeroExterno), Monto: a.Monto,
			SaldoAntes: a.SaldoAntes, SaldoDespues: a.SaldoAntes - a.Monto,
		}
		if a.PedidoID.Valid {
			ar.PedidoID = &a.PedidoID.Int64
		}
		res.Aplicaciones = append(res.Aplicaciones, ar)
		aplicado += a.Monto
	}
	res.SaldoAFavor = r.Valor - aplicado
	return res, nil
}

type AbonoPagoFinal struct {
	Tipo     string    `json:"tipo"` // abono | aplicacion_saldo_favor
	Monto    int64     `json:"monto"`
	Fecha    time.Time `json:"fecha"`
	Recibo   *string   `json:"recibo"`
	Medio    *string   `json:"medio"`
	Cuenta   *string   `json:"cuenta"`
	FechaReg time.Time `json:"registrado_en"`
}

type PagoFinal struct {
	Cuenta      CuentaEstado     `json:"cuenta"`
	ClienteID   int64            `json:"cliente_id"`
	RazonSocial string           `json:"razon_social"`
	Documento   *string          `json:"documento"`
	Sucursal    string           `json:"sucursal"`
	Abonos      []AbonoPagoFinal `json:"abonos"`
	PagadaEn    time.Time        `json:"pagada_en"`
}

// PagoFinal: el recibo de una cuenta pagada, con cada abono vigente (fecha,
// valor, medio y cuenta). Los abonos de recibos anulados no aparecen.
func (s *Service) PagoFinal(ctx context.Context, actor auth.Sesion, cuentaID int64) (PagoFinal, error) {
	c, err := s.q.CuentaParaCambio(ctx, cuentaID)
	if database.NoEncontrado(err) {
		return PagoFinal{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return PagoFinal{}, err
	}
	prov, _, err := alcance(actor, nil)
	if err != nil || (prov.Valid && c.ProveedorID != prov.Int64) {
		return PagoFinal{}, auth.ErrNoEncontrado
	}
	if _, err := actor.SucursalesVisibles(&c.SucursalID); err != nil {
		return PagoFinal{}, auth.ErrNoEncontrado
	}
	if c.AnuladaEn.Valid || c.Saldo > 0 {
		return PagoFinal{}, validacion.Nuevo("cuenta", "La cuenta todavía no está pagada")
	}
	estado, err := s.armarEstado(ctx, c.ClienteID, pgtype.Int8{Int64: c.ProveedorID, Valid: true}, []int64{c.SucursalID})
	if err != nil {
		return PagoFinal{}, err
	}
	res := PagoFinal{ClienteID: estado.ClienteID, RazonSocial: estado.RazonSocial, Documento: estado.Documento, Abonos: []AbonoPagoFinal{}}
	for _, e := range estado.Sucursales {
		res.Sucursal = e.Sucursal
		for _, ce := range e.Cuentas {
			if ce.ID == cuentaID {
				res.Cuenta = ce
			}
		}
	}
	movs, err := s.q.MovimientosDeCuenta(ctx, cuentaID)
	if err != nil {
		return PagoFinal{}, err
	}
	for _, mv := range movs {
		if mv.Monto >= 0 || mv.AnuladoEn.Valid { // reversiones y abonos de recibos anulados
			continue
		}
		a := AbonoPagoFinal{Tipo: mv.Tipo, Monto: -mv.Monto, Fecha: mv.CreadoEn.Time, FechaReg: mv.CreadoEn.Time}
		if mv.Numero.Valid {
			n := NumeroRecibo(mv.Prefijo.String, mv.Numero.Int32)
			a.Recibo, a.Medio, a.Fecha = &n, ptrTexto(mv.Medio), mv.Fecha.Time
		}
		if mv.Banco.Valid {
			cta := mv.Banco.String + " " + Enmascarar(mv.CuentaNumero.String)
			a.Cuenta = &cta
		}
		res.Abonos = append(res.Abonos, a)
		if a.Fecha.After(res.PagadaEn) {
			res.PagadaEn = a.Fecha
		}
	}
	return res, nil
}

// avisosMora agrega a cada cuenta el bono en riesgo y, en el panel, los
// intereses por aprobar (docs/plan-fase10-mora-entrega.md).
func (s *Service) avisosMora(ctx context.Context, res *EstadoCuentaCliente, clienteID int64, ids []int64, pos map[int64]int, panel bool, hoy time.Time) error {
	cuenta := func(suc, id int64) *CuentaEstado {
		e := &res.Sucursales[pos[suc]]
		for i := range e.Cuentas {
			if e.Cuentas[i].ID == id {
				return &e.Cuentas[i]
			}
		}
		return nil
	}
	riesgo, err := s.q.BonosEnRiesgo(ctx, db.BonosEnRiesgoParams{ClienteID: clienteID, SucursalIds: ids, Hoy: Fecha(hoy)})
	if err != nil {
		return err
	}
	for _, b := range riesgo {
		if c := cuenta(b.SucursalID, b.CuentaID); c != nil && b.Valor > 0 {
			c.BonoEnRiesgo = &BonoEnRiesgo{Valor: b.Valor, FechaLimite: b.FechaLimite.Time}
		}
	}
	if !panel {
		return nil
	}
	props, err := s.q.InteresesPropuestosDeCliente(ctx, db.InteresesPropuestosDeClienteParams{ClienteID: clienteID, SucursalIds: ids})
	if err != nil {
		return err
	}
	for _, p := range props {
		for _, e := range res.Sucursales {
			for i := range e.Cuentas {
				if e.Cuentas[i].ID == p.CuentaID {
					e.Cuentas[i].InteresPropuesto = &InteresPropuesto{Valor: p.Valor, Desde: p.Desde.Time, Hasta: p.Hasta.Time}
				}
			}
		}
	}
	return nil
}
