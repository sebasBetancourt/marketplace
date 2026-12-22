package caja

// Turnos, resumen, movimientos, egresos, otros ingresos, traslados, categorías
// y saldos iniciales (docs/plan-fase5-mostrador-caja.md, paso 3). Las
// escrituras son de un usuario de la cuenta; el superadmin no ve cajas.

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/fecha"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
	"github.com/sebasBetancourt/marketplace/api/internal/sucursales"
)

const (
	maxConcepto     = 200
	maxBeneficiario = 120
	maxDocumento    = 20
	maxNota         = 500
	maxMotivo       = 300
	maxCategoria    = 60
	diasAtras       = 31 // un egreso o ingreso se registra con fecha de hasta un mes atrás
	porPagina       = 50
)

var (
	ErrSoloCuenta      = errors.New("solo un usuario de la distribuidora maneja la caja")
	ErrTurnoAbierto    = errors.New("la caja ya está abierta")
	ErrTurnoCerrado    = errors.New("el turno ya está cerrado")
	ErrYaAnulado       = errors.New("ya está anulado")
	ErrSaldoInicial    = errors.New("la cuenta ya tiene saldo inicial")
	ErrCategoriaExiste = errors.New("ya existe una categoría con ese nombre")
)

type Service struct {
	pool  *pgxpool.Pool
	q     *db.Queries
	audit *auditoria.Registrador
}

func NuevoService(pool *pgxpool.Pool, audit *auditoria.Registrador) *Service {
	return &Service{pool: pool, q: db.New(pool), audit: audit}
}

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

func violaUnico(err error, restriccion string) bool {
	r, ok := database.ViolacionUnica(err)
	return ok && r == restriccion
}

func texto(v string) pgtype.Text { return pgtype.Text{String: v, Valid: v != ""} }

func ptrTexto(t pgtype.Text) *string {
	if !t.Valid {
		return nil
	}
	return &t.String
}

func ptrInt(t pgtype.Int8) *int64 {
	if !t.Valid {
		return nil
	}
	return &t.Int64
}

func ptrHora(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	return &t.Time
}

// leerFecha: vacía = hoy; nunca futura ni de hace más de un mes.
func leerFecha(v string) (time.Time, error) {
	hoy := fecha.Hoy()
	if v == "" {
		return hoy, nil
	}
	f, err := time.Parse(time.DateOnly, v)
	if err != nil {
		return time.Time{}, validacion.Nuevo("fecha", "Fecha inválida")
	}
	if f.After(hoy) {
		return time.Time{}, validacion.Nuevo("fecha", "La fecha no puede ser futura")
	}
	if hoy.Sub(f) > diasAtras*24*time.Hour {
		return time.Time{}, validacion.Nuevo("fecha", "La fecha es de hace más de un mes")
	}
	return f, nil
}

// visible: lo de otra cuenta u otra sucursal responde 404.
func visible(actor auth.Sesion, proveedorID, sucursalID int64) error {
	if actor.ProveedorID == nil || *actor.ProveedorID != proveedorID {
		return auth.ErrNoEncontrado
	}
	if _, err := actor.SucursalesVisibles(&sucursalID); err != nil {
		return auth.ErrNoEncontrado
	}
	return nil
}

// ---------------------------------------------------------------------------
// Turnos y resumen
// ---------------------------------------------------------------------------

type TotalTurno struct {
	Medio    string `json:"medio"`
	Origen   string `json:"origen"`
	Cantidad int32  `json:"cantidad"`
	Valor    int64  `json:"valor"`
}

type Turno struct {
	ID         int64      `json:"id"`
	SucursalID int64      `json:"sucursal_id"`
	Sucursal   string     `json:"sucursal"`
	Base       int64      `json:"base"`
	AbiertoEn  time.Time  `json:"abierto_en"`
	AbiertoPor string     `json:"abierto_por"`
	Abierto    bool       `json:"abierto"`
	CerradoEn  *time.Time `json:"cerrado_en"`
	CerradoPor *string    `json:"cerrado_por"`
	// Abierto: el efectivo que debería haber ahora. Cerrado: el que debía haber al cerrar.
	Esperado   int64        `json:"esperado"`
	Contado    *int64       `json:"contado"`
	Diferencia *int64       `json:"diferencia"` // contado − esperado: + sobra, − falta
	NotaCierre *string      `json:"nota_cierre"`
	Totales    []TotalTurno `json:"totales"`
}

func (s *Service) turno(ctx context.Context, q *db.Queries, id int64) (Turno, error) {
	t, err := q.ObtenerTurno(ctx, id)
	if err != nil {
		return Turno{}, err
	}
	res := Turno{
		ID: t.ID, SucursalID: t.SucursalID, Sucursal: t.Sucursal, Base: t.Base, AbiertoEn: t.AbiertoEn.Time,
		AbiertoPor: t.AbiertoPor, Abierto: !t.CerradoEn.Valid, CerradoEn: ptrHora(t.CerradoEn),
		CerradoPor: ptrTexto(t.CerradoPor), Contado: ptrInt(t.Contado), NotaCierre: ptrTexto(t.NotaCierre),
		Totales: []TotalTurno{},
	}
	if t.CerradoEn.Valid {
		res.Esperado = t.Esperado.Int64
		d := t.Contado.Int64 - t.Esperado.Int64
		res.Diferencia = &d
	} else if res.Esperado, err = q.EfectivoDelTurno(ctx, id); err != nil {
		return Turno{}, err
	}
	filas, err := q.TotalesDelTurno(ctx, pgtype.Int8{Int64: id, Valid: true})
	if err != nil {
		return Turno{}, err
	}
	for _, f := range filas {
		res.Totales = append(res.Totales, TotalTurno{Medio: f.Medio, Origen: f.Origen, Cantidad: f.Cantidad, Valor: f.Valor})
	}
	return res, nil
}

type CuentaSaldo struct {
	ID           int64      `json:"id"`
	Banco        string     `json:"banco"`
	Tipo         string     `json:"tipo"`
	Numero       string     `json:"numero"` // ****1234
	Compartida   bool       `json:"compartida"`
	Activa       bool       `json:"activa"`
	Saldo        int64      `json:"saldo"`
	SaldoInicial *time.Time `json:"saldo_inicial_desde"` // null = sin saldo inicial: el saldo es solo lo movido desde la caja
}

type Resumen struct {
	SucursalID int64 `json:"sucursal_id"`
	// El turno abierto o, si no hay, el último cerrado; null si la caja nunca se abrió.
	Turno *Turno `json:"turno"`
	// Para abrir: lo contado al cerrar el último turno.
	BaseSugerida int64 `json:"base_sugerida"`
	// Solo con caja:ver (quien solo vende no ve los saldos de los bancos).
	Cuentas []CuentaSaldo `json:"cuentas"`
}

func enmascarar(n string) string {
	if len(n) <= 4 {
		return n
	}
	return "****" + n[len(n)-4:]
}

func (s *Service) Resumen(ctx context.Context, actor auth.Sesion, sucursal *int64, conSaldos bool) (Resumen, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return Resumen{}, err
	}
	suc, err := sucursales.Resolver(ctx, s.q, actor, sucursal)
	if err != nil {
		return Resumen{}, err
	}
	res := Resumen{SucursalID: suc, Cuentas: []CuentaSaldo{}}
	id, err := s.q.UltimoTurno(ctx, suc)
	if err != nil && !database.NoEncontrado(err) {
		return Resumen{}, err
	}
	if err == nil {
		t, err := s.turno(ctx, s.q, id)
		if err != nil {
			return Resumen{}, err
		}
		res.Turno = &t
		if !t.Abierto && t.Contado != nil {
			res.BaseSugerida = *t.Contado
		}
	}
	if conSaldos {
		filas, err := s.q.SaldosCuentas(ctx, db.SaldosCuentasParams{ProveedorID: prov, SucursalIds: []int64{suc}})
		if err != nil {
			return Resumen{}, err
		}
		for _, f := range filas {
			c := CuentaSaldo{
				ID: f.ID, Banco: f.Banco, Tipo: f.Tipo, Numero: enmascarar(f.Numero), Compartida: !f.SucursalID.Valid,
				Activa: f.Activa, Saldo: f.Saldo,
			}
			if f.SaldoInicialFecha.Valid {
				c.SaldoInicial = &f.SaldoInicialFecha.Time
			}
			res.Cuentas = append(res.Cuentas, c)
		}
	}
	return res, nil
}

func (s *Service) AbrirTurno(ctx context.Context, actor auth.Sesion, sucursal *int64, base int64, m auth.Meta) (Turno, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return Turno{}, err
	}
	suc, err := sucursales.Resolver(ctx, s.q, actor, sucursal)
	if err != nil {
		return Turno{}, err
	}
	if base < 0 || base > valorMaximo {
		return Turno{}, validacion.Nuevo("base", "Escribe el efectivo con que abres la caja")
	}
	var id int64
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		id, err = q.AbrirTurno(ctx, db.AbrirTurnoParams{ProveedorID: prov, SucursalID: suc, Base: base, UsuarioID: actor.UsuarioID})
		if violaUnico(err, "turnos_caja_abierto_idx") {
			return ErrTurnoAbierto
		}
		if err != nil {
			return err
		}
		s.evento(ctx, q, actor, auditoria.TurnoAbierto, "turno_caja", id, m, map[string]any{"sucursal_id": suc, "base": base})
		return nil
	})
	if err != nil {
		return Turno{}, err
	}
	return s.turno(ctx, s.q, id)
}

// CerrarTurno: lo contado contra lo esperado. Si no cuadra, la nota es obligatoria (D9).
func (s *Service) CerrarTurno(ctx context.Context, actor auth.Sesion, id, contado int64, nota string, m auth.Meta) (Turno, error) {
	if _, err := cuentaDe(actor); err != nil {
		return Turno{}, err
	}
	if contado < 0 || contado > valorMaximo {
		return Turno{}, validacion.Nuevo("contado", "Escribe el efectivo que contaste")
	}
	nota, err := validacion.Texto("nota", nota, maxNota, false)
	if err != nil {
		return Turno{}, err
	}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		t, err := q.ObtenerTurno(ctx, id)
		if database.NoEncontrado(err) {
			return auth.ErrNoEncontrado
		}
		if err != nil {
			return err
		}
		if err := visible(actor, t.ProveedorID, t.SucursalID); err != nil {
			return err
		}
		// El bloqueo del turno: nada en efectivo entra mientras se cierra.
		abierto, err := q.TurnoAbiertoParaEscribir(ctx, t.SucursalID)
		if database.NoEncontrado(err) || (err == nil && abierto.ID != id) {
			return ErrTurnoCerrado
		}
		if err != nil {
			return err
		}
		esperado, err := q.EfectivoDelTurno(ctx, id)
		if err != nil {
			return err
		}
		if contado < esperado && nota == "" {
			return validacion.Nuevof("nota", "Faltan %s: escribe qué pasó", Pesos(esperado-contado))
		}
		if contado > esperado && nota == "" {
			return validacion.Nuevof("nota", "Sobran %s: escribe qué pasó", Pesos(contado-esperado))
		}
		if err := q.CerrarTurno(ctx, db.CerrarTurnoParams{
			ID: id, UsuarioID: pgtype.Int8{Int64: actor.UsuarioID, Valid: true},
			Esperado: pgtype.Int8{Int64: esperado, Valid: true}, Contado: pgtype.Int8{Int64: contado, Valid: true}, Nota: texto(nota),
		}); err != nil {
			return err
		}
		s.evento(ctx, q, actor, auditoria.TurnoCerrado, "turno_caja", id, m, map[string]any{
			"esperado": esperado, "contado": contado, "diferencia": contado - esperado,
		})
		return nil
	})
	if err != nil {
		return Turno{}, err
	}
	return s.turno(ctx, s.q, id)
}

func (s *Service) ObtenerTurno(ctx context.Context, actor auth.Sesion, id int64) (Turno, error) {
	t, err := s.q.ObtenerTurno(ctx, id)
	if database.NoEncontrado(err) {
		return Turno{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return Turno{}, err
	}
	if err := visible(actor, t.ProveedorID, t.SucursalID); err != nil {
		return Turno{}, err
	}
	return s.turno(ctx, s.q, id)
}

type FilaTurno struct {
	ID         int64      `json:"id"`
	SucursalID int64      `json:"sucursal_id"`
	Sucursal   string     `json:"sucursal"`
	Base       int64      `json:"base"`
	AbiertoEn  time.Time  `json:"abierto_en"`
	AbiertoPor string     `json:"abierto_por"`
	CerradoEn  *time.Time `json:"cerrado_en"`
	CerradoPor *string    `json:"cerrado_por"`
	Esperado   *int64     `json:"esperado"`
	Contado    *int64     `json:"contado"`
	Diferencia *int64     `json:"diferencia"`
}

func (s *Service) Turnos(ctx context.Context, actor auth.Sesion, sucursal *int64, pagina int32) ([]FilaTurno, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return nil, err
	}
	ids, err := actor.SucursalesVisibles(sucursal)
	if err != nil {
		return nil, err
	}
	filas, err := s.q.ListarTurnos(ctx, db.ListarTurnosParams{
		ProveedorID: prov, SucursalIds: ids, Limite: porPagina, Desplazamiento: max(pagina-1, 0) * porPagina,
	})
	if err != nil {
		return nil, err
	}
	res := make([]FilaTurno, 0, len(filas))
	for _, f := range filas {
		t := FilaTurno{
			ID: f.ID, SucursalID: f.SucursalID, Sucursal: f.Sucursal, Base: f.Base, AbiertoEn: f.AbiertoEn.Time,
			AbiertoPor: f.AbiertoPor, CerradoEn: ptrHora(f.CerradoEn), CerradoPor: ptrTexto(f.CerradoPor),
			Esperado: ptrInt(f.Esperado), Contado: ptrInt(f.Contado),
		}
		if f.Esperado.Valid {
			d := f.Contado.Int64 - f.Esperado.Int64
			t.Diferencia = &d
		}
		res = append(res, t)
	}
	return res, nil
}

// ---------------------------------------------------------------------------
// Movimientos
// ---------------------------------------------------------------------------

type FiltroMovimientos struct {
	SucursalID *int64
	TurnoID    *int64
	CuentaID   *int64
	Medio      string
	Origen     string
	Desde      string
	Hasta      string
	Pagina     int32
}

type MovimientoFila struct {
	ID         int64     `json:"id"`
	SucursalID int64     `json:"sucursal_id"`
	Sucursal   string    `json:"sucursal"`
	Medio      string    `json:"medio"`
	TurnoID    *int64    `json:"turno_id"`
	Cuenta     *string   `json:"cuenta"` // "Bancolombia ****1234"
	Valor      int64     `json:"valor"`
	Origen     string    `json:"origen"`
	Fecha      time.Time `json:"fecha"`
	CreadoEn   time.Time `json:"creado_en"`
	CreadoPor  string    `json:"creado_por"`
	// El documento de origen, para mostrarlo y enlazarlo.
	Documento   string `json:"documento"` // "VM-0001", "RC-0003", "Pedido #12", el concepto…
	VentaID     *int64 `json:"venta_id"`
	ReciboID    *int64 `json:"recibo_id"`
	SubpedidoID *int64 `json:"subpedido_id"`
	EgresoID    *int64 `json:"egreso_id"`
	IngresoID   *int64 `json:"ingreso_id"`
}

type Movimientos struct {
	Filas  []MovimientoFila `json:"filas"`
	Total  int32            `json:"total"`
	Pagina int32            `json:"pagina"`
}

func fechaOpcional(campo, v string) (pgtype.Date, error) {
	if v == "" {
		return pgtype.Date{}, nil
	}
	f, err := time.Parse(time.DateOnly, v)
	if err != nil {
		return pgtype.Date{}, validacion.Nuevo(campo, "Fecha inválida")
	}
	return pgtype.Date{Time: f, Valid: true}, nil
}

func (s *Service) Movimientos(ctx context.Context, actor auth.Sesion, f FiltroMovimientos) (Movimientos, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return Movimientos{}, err
	}
	ids, err := actor.SucursalesVisibles(f.SucursalID)
	if err != nil {
		return Movimientos{}, err
	}
	desde, err := fechaOpcional("desde", f.Desde)
	if err != nil {
		return Movimientos{}, err
	}
	hasta, err := fechaOpcional("hasta", f.Hasta)
	if err != nil {
		return Movimientos{}, err
	}
	pagina := max(f.Pagina, 1)
	filas, err := s.q.ListarMovimientosCaja(ctx, db.ListarMovimientosCajaParams{
		ProveedorID: prov, SucursalIds: ids, TurnoID: opcional(f.TurnoID), CuentaID: opcional(f.CuentaID),
		Medio: texto(f.Medio), Origen: texto(f.Origen), Desde: desde, Hasta: hasta,
		Limite: porPagina, Desplazamiento: (pagina - 1) * porPagina,
	})
	if err != nil {
		return Movimientos{}, err
	}
	res := Movimientos{Filas: make([]MovimientoFila, 0, len(filas)), Pagina: pagina}
	for _, r := range filas {
		res.Total = r.TotalFilas
		mv := MovimientoFila{
			ID: r.ID, SucursalID: r.SucursalID, Sucursal: r.Sucursal, Medio: r.Medio, TurnoID: ptrInt(r.TurnoID),
			Valor: r.Valor, Origen: r.Origen, Fecha: r.Fecha.Time, CreadoEn: r.CreadoEn.Time, CreadoPor: r.CreadoPor,
			VentaID: ptrInt(r.VentaID), ReciboID: ptrInt(r.ReciboID), SubpedidoID: ptrInt(r.SubpedidoID),
			EgresoID: ptrInt(r.EgresoID), IngresoID: ptrInt(r.IngresoID),
		}
		if r.CuentaBanco.Valid {
			c := r.CuentaBanco.String + " " + enmascarar(r.CuentaNumero.String)
			mv.Cuenta = &c
		}
		switch {
		case r.VentaPrefijo.Valid:
			mv.Documento = Numero(r.VentaPrefijo.String, r.VentaNumero.Int32)
		case r.ReciboPrefijo.Valid:
			mv.Documento = Numero(r.ReciboPrefijo.String, r.ReciboNumero.Int32)
		case r.PedidoID.Valid:
			mv.Documento = fmt.Sprintf("Pedido #%d", r.PedidoID.Int64)
		case r.EgresoConcepto.Valid:
			mv.Documento = r.EgresoCategoria.String + ": " + r.EgresoConcepto.String
		case r.IngresoConcepto.Valid:
			mv.Documento = r.IngresoConcepto.String
		case r.TrasladoSentido.String == "consignacion":
			mv.Documento = "Consignación al banco"
		case r.TrasladoSentido.String == "retiro":
			mv.Documento = "Retiro del banco"
		case r.Origen == OrigenSaldoInicial:
			mv.Documento = "Saldo inicial"
		case r.Origen == OrigenCobroFactura || r.Origen == OrigenAnulacionCobroFactura:
			mv.Documento = "Factura directa"
		case r.Origen == OrigenDevolucionSaldoFavor:
			mv.Documento = "Saldo a favor"
		}
		res.Filas = append(res.Filas, mv)
	}
	return res, nil
}

// ---------------------------------------------------------------------------
// Egresos
// ---------------------------------------------------------------------------

type NuevoEgreso struct {
	SucursalID            *int64 `json:"sucursal_id"`
	Fecha                 string `json:"fecha"`
	Valor                 int64  `json:"valor"`
	Medio                 string `json:"medio"`
	CuentaBancariaID      *int64 `json:"cuenta_bancaria_id"`
	CategoriaID           int64  `json:"categoria_id"`
	Deducible             bool   `json:"deducible"`
	Beneficiario          string `json:"beneficiario"`
	BeneficiarioDocumento string `json:"beneficiario_documento"`
	Concepto              string `json:"concepto"`
}

type Egreso struct {
	ID                    int64     `json:"id"`
	SucursalID            int64     `json:"sucursal_id"`
	Sucursal              string    `json:"sucursal"`
	Fecha                 time.Time `json:"fecha"`
	Valor                 int64     `json:"valor"`
	Medio                 string    `json:"medio"`
	Cuenta                *string   `json:"cuenta"`
	TurnoID               *int64    `json:"turno_id"`
	CategoriaID           int64     `json:"categoria_id"`
	Categoria             string    `json:"categoria"`
	Deducible             bool      `json:"deducible"`
	Beneficiario          string    `json:"beneficiario"`
	BeneficiarioDocumento *string   `json:"beneficiario_documento"`
	Concepto              string    `json:"concepto"`
	ConSoporte            bool      `json:"con_soporte"`
	Anulado               bool      `json:"anulado"`
	MotivoAnulacion       *string   `json:"motivo_anulacion"`
	CreadoEn              time.Time `json:"creado_en"`
	CreadoPor             string    `json:"creado_por"`
	adjunto               string
}

func egresoDe(e db.ObtenerEgresoRow) Egreso {
	res := Egreso{
		ID: e.ID, SucursalID: e.SucursalID, Sucursal: e.Sucursal, Fecha: e.Fecha.Time, Valor: e.Valor, Medio: e.Medio,
		TurnoID: ptrInt(e.TurnoID), CategoriaID: e.CategoriaID, Categoria: e.Categoria, Deducible: e.Deducible,
		Beneficiario: e.Beneficiario, BeneficiarioDocumento: ptrTexto(e.BeneficiarioDocumento), Concepto: e.Concepto,
		ConSoporte: e.Adjunto.Valid, Anulado: e.AnuladoEn.Valid, MotivoAnulacion: ptrTexto(e.MotivoAnulacion),
		CreadoEn: e.CreadoEn.Time, CreadoPor: e.CreadoPor, adjunto: e.Adjunto.String,
	}
	if e.CuentaBanco.Valid {
		c := e.CuentaBanco.String + " " + enmascarar(e.CuentaNumero.String)
		res.Cuenta = &c
	}
	return res
}

func validarMedio(medio string, cuenta *int64) error {
	switch medio {
	case Efectivo:
		if cuenta != nil {
			return validacion.Nuevo("cuenta_bancaria_id", "En efectivo no lleva cuenta bancaria")
		}
	case Transferencia:
		if cuenta == nil {
			return validacion.Nuevo("cuenta_bancaria_id", "Elige la cuenta bancaria")
		}
	default:
		return validacion.Nuevo("medio", "Elige efectivo o transferencia")
	}
	return nil
}

// CrearEgreso registra la salida de dinero (D13). El adjunto ya se guardó en
// el almacenamiento privado; si esto falla, quien llama lo borra.
func (s *Service) CrearEgreso(ctx context.Context, actor auth.Sesion, in NuevoEgreso, adjunto string, m auth.Meta) (Egreso, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return Egreso{}, err
	}
	suc, err := sucursales.Resolver(ctx, s.q, actor, in.SucursalID)
	if err != nil {
		return Egreso{}, err
	}
	f, err := leerFecha(in.Fecha)
	if err != nil {
		return Egreso{}, err
	}
	if in.Valor <= 0 || in.Valor > valorMaximo {
		return Egreso{}, validacion.Nuevo("valor", "Escribe el valor del egreso")
	}
	if err := validarMedio(in.Medio, in.CuentaBancariaID); err != nil {
		return Egreso{}, err
	}
	beneficiario, err := validacion.Texto("beneficiario", in.Beneficiario, maxBeneficiario, true)
	if err != nil {
		return Egreso{}, validacion.Nuevo("beneficiario", "Escribe a quién se le pagó")
	}
	documento, err := validacion.Texto("beneficiario_documento", in.BeneficiarioDocumento, maxDocumento, false)
	if err != nil {
		return Egreso{}, err
	}
	concepto, err := validacion.Texto("concepto", in.Concepto, maxConcepto, true)
	if err != nil {
		return Egreso{}, validacion.Nuevo("concepto", "Escribe el concepto del egreso")
	}
	var id int64
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		ok, err := q.CategoriaEgresoActiva(ctx, db.CategoriaEgresoActivaParams{ID: in.CategoriaID, ProveedorID: prov})
		if err != nil {
			return err
		}
		if !ok {
			return validacion.Nuevo("categoria_id", "Elige la categoría")
		}
		id, err = q.CrearEgreso(ctx, db.CrearEgresoParams{
			ProveedorID: prov, SucursalID: suc, Fecha: pgtype.Date{Time: f, Valid: true}, Valor: in.Valor, Medio: in.Medio,
			CuentaBancariaID: opcional(in.CuentaBancariaID), CategoriaID: in.CategoriaID, Deducible: in.Deducible,
			Beneficiario: beneficiario, BeneficiarioDocumento: texto(documento), Concepto: concepto,
			Adjunto: texto(adjunto), CreadoPor: actor.UsuarioID,
		})
		if err != nil {
			return err
		}
		turno, err := Registrar(ctx, q, Movimiento{
			ProveedorID: prov, SucursalID: suc, Medio: in.Medio, CuentaBancariaID: in.CuentaBancariaID,
			Valor: -in.Valor, Origen: OrigenEgreso, Fecha: f, UsuarioID: actor.UsuarioID, EgresoID: &id,
		})
		if err != nil {
			return err
		}
		if turno.Valid {
			if err := q.FijarTurnoEgreso(ctx, db.FijarTurnoEgresoParams{ID: id, TurnoID: turno}); err != nil {
				return err
			}
		}
		s.evento(ctx, q, actor, auditoria.EgresoCreado, "egreso", id, m, map[string]any{
			"valor": in.Valor, "medio": in.Medio, "concepto": concepto, "deducible": in.Deducible, "soporte": adjunto != "",
		})
		return nil
	})
	if err != nil {
		return Egreso{}, err
	}
	return s.ObtenerEgreso(ctx, actor, id)
}

func (s *Service) ObtenerEgreso(ctx context.Context, actor auth.Sesion, id int64) (Egreso, error) {
	e, err := s.q.ObtenerEgreso(ctx, id)
	if database.NoEncontrado(err) {
		return Egreso{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return Egreso{}, err
	}
	if err := visible(actor, e.ProveedorID, e.SucursalID); err != nil {
		return Egreso{}, err
	}
	return egresoDe(e), nil
}

// Soporte: el nombre del archivo privado de un egreso visible para la sesión.
func (s *Service) Soporte(ctx context.Context, actor auth.Sesion, id int64) (string, error) {
	e, err := s.ObtenerEgreso(ctx, actor, id)
	if err != nil {
		return "", err
	}
	if e.adjunto == "" {
		return "", auth.ErrNoEncontrado
	}
	return e.adjunto, nil
}

type FiltroEgresos struct {
	SucursalID  *int64
	CategoriaID *int64
	Deducible   *bool
	Desde       string
	Hasta       string
	Pagina      int32
}

type FilaEgreso struct {
	ID           int64     `json:"id"`
	SucursalID   int64     `json:"sucursal_id"`
	Sucursal     string    `json:"sucursal"`
	Fecha        time.Time `json:"fecha"`
	Valor        int64     `json:"valor"`
	Medio        string    `json:"medio"`
	Categoria    string    `json:"categoria"`
	Deducible    bool      `json:"deducible"`
	Beneficiario string    `json:"beneficiario"`
	Concepto     string    `json:"concepto"`
	ConSoporte   bool      `json:"con_soporte"`
	Anulado      bool      `json:"anulado"`
	CreadoPor    string    `json:"creado_por"`
}

type Egresos struct {
	Filas  []FilaEgreso `json:"filas"`
	Total  int32        `json:"total"`
	Pagina int32        `json:"pagina"`
}

func (s *Service) Egresos(ctx context.Context, actor auth.Sesion, f FiltroEgresos) (Egresos, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return Egresos{}, err
	}
	ids, err := actor.SucursalesVisibles(f.SucursalID)
	if err != nil {
		return Egresos{}, err
	}
	desde, err := fechaOpcional("desde", f.Desde)
	if err != nil {
		return Egresos{}, err
	}
	hasta, err := fechaOpcional("hasta", f.Hasta)
	if err != nil {
		return Egresos{}, err
	}
	deducible := pgtype.Bool{}
	if f.Deducible != nil {
		deducible = pgtype.Bool{Bool: *f.Deducible, Valid: true}
	}
	pagina := max(f.Pagina, 1)
	filas, err := s.q.ListarEgresos(ctx, db.ListarEgresosParams{
		ProveedorID: prov, SucursalIds: ids, CategoriaID: opcional(f.CategoriaID), Deducible: deducible,
		Desde: desde, Hasta: hasta, Limite: porPagina, Desplazamiento: (pagina - 1) * porPagina,
	})
	if err != nil {
		return Egresos{}, err
	}
	res := Egresos{Filas: make([]FilaEgreso, 0, len(filas)), Pagina: pagina}
	for _, r := range filas {
		res.Total = r.TotalFilas
		res.Filas = append(res.Filas, FilaEgreso{
			ID: r.ID, SucursalID: r.SucursalID, Sucursal: r.Sucursal, Fecha: r.Fecha.Time, Valor: r.Valor, Medio: r.Medio,
			Categoria: r.Categoria, Deducible: r.Deducible, Beneficiario: r.Beneficiario, Concepto: r.Concepto,
			ConSoporte: r.ConSoporte, Anulado: r.AnuladoEn.Valid, CreadoPor: r.CreadoPor,
		})
	}
	return res, nil
}

// AnularEgreso devuelve el dinero a donde salió (al turno abierto, si fue en efectivo).
func (s *Service) AnularEgreso(ctx context.Context, actor auth.Sesion, id int64, motivo string, m auth.Meta) (Egreso, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return Egreso{}, err
	}
	motivo, err = validacion.Texto("motivo", motivo, maxMotivo, true)
	if err != nil {
		return Egreso{}, validacion.Nuevo("motivo", "Escribe por qué anulas el egreso")
	}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		e, err := q.EgresoParaAnular(ctx, id)
		if database.NoEncontrado(err) {
			return auth.ErrNoEncontrado
		}
		if err != nil {
			return err
		}
		if err := visible(actor, e.ProveedorID, e.SucursalID); err != nil {
			return err
		}
		if e.AnuladoEn.Valid {
			return ErrYaAnulado
		}
		if e.CompraID.Valid {
			return validacion.Nuevo("egreso", "Este egreso es el pago de una compra: anula la compra")
		}
		if _, err := Registrar(ctx, q, Movimiento{
			ProveedorID: prov, SucursalID: e.SucursalID, Medio: e.Medio, CuentaBancariaID: ptrInt(e.CuentaBancariaID),
			Valor: e.Valor, Origen: OrigenAnulacionEgreso, Fecha: fecha.Hoy(), UsuarioID: actor.UsuarioID, EgresoID: &id,
		}); err != nil {
			return err
		}
		if err := q.AnularEgreso(ctx, db.AnularEgresoParams{
			ID: id, UsuarioID: pgtype.Int8{Int64: actor.UsuarioID, Valid: true}, Motivo: texto(motivo),
		}); err != nil {
			return err
		}
		s.evento(ctx, q, actor, auditoria.EgresoAnulado, "egreso", id, m, map[string]any{"valor": e.Valor, "motivo": motivo})
		return nil
	})
	if err != nil {
		return Egreso{}, err
	}
	return s.ObtenerEgreso(ctx, actor, id)
}

// ---------------------------------------------------------------------------
// Otros ingresos (D14)
// ---------------------------------------------------------------------------

type NuevoIngreso struct {
	SucursalID       *int64 `json:"sucursal_id"`
	Fecha            string `json:"fecha"`
	Valor            int64  `json:"valor"`
	Medio            string `json:"medio"`
	CuentaBancariaID *int64 `json:"cuenta_bancaria_id"`
	Concepto         string `json:"concepto"`
}

func (s *Service) CrearIngreso(ctx context.Context, actor auth.Sesion, in NuevoIngreso, m auth.Meta) (int64, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return 0, err
	}
	suc, err := sucursales.Resolver(ctx, s.q, actor, in.SucursalID)
	if err != nil {
		return 0, err
	}
	f, err := leerFecha(in.Fecha)
	if err != nil {
		return 0, err
	}
	if in.Valor <= 0 || in.Valor > valorMaximo {
		return 0, validacion.Nuevo("valor", "Escribe el valor del ingreso")
	}
	if err := validarMedio(in.Medio, in.CuentaBancariaID); err != nil {
		return 0, err
	}
	concepto, err := validacion.Texto("concepto", in.Concepto, maxConcepto, true)
	if err != nil {
		return 0, validacion.Nuevo("concepto", "Escribe el concepto del ingreso")
	}
	var id int64
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		id, err = q.CrearIngresoCaja(ctx, db.CrearIngresoCajaParams{
			ProveedorID: prov, SucursalID: suc, Fecha: pgtype.Date{Time: f, Valid: true}, Valor: in.Valor, Medio: in.Medio,
			CuentaBancariaID: opcional(in.CuentaBancariaID), Concepto: concepto, CreadoPor: actor.UsuarioID,
		})
		if err != nil {
			return err
		}
		turno, err := Registrar(ctx, q, Movimiento{
			ProveedorID: prov, SucursalID: suc, Medio: in.Medio, CuentaBancariaID: in.CuentaBancariaID,
			Valor: in.Valor, Origen: OrigenIngreso, Fecha: f, UsuarioID: actor.UsuarioID, IngresoID: &id,
		})
		if err != nil {
			return err
		}
		if turno.Valid {
			if err := q.FijarTurnoIngreso(ctx, db.FijarTurnoIngresoParams{ID: id, TurnoID: turno}); err != nil {
				return err
			}
		}
		s.evento(ctx, q, actor, auditoria.IngresoCreado, "ingreso_caja", id, m, map[string]any{
			"valor": in.Valor, "medio": in.Medio, "concepto": concepto,
		})
		return nil
	})
	return id, err
}

func (s *Service) AnularIngreso(ctx context.Context, actor auth.Sesion, id int64, motivo string, m auth.Meta) error {
	prov, err := cuentaDe(actor)
	if err != nil {
		return err
	}
	motivo, err = validacion.Texto("motivo", motivo, maxMotivo, true)
	if err != nil {
		return validacion.Nuevo("motivo", "Escribe por qué anulas el ingreso")
	}
	return database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		i, err := q.IngresoParaAnular(ctx, id)
		if database.NoEncontrado(err) {
			return auth.ErrNoEncontrado
		}
		if err != nil {
			return err
		}
		if err := visible(actor, i.ProveedorID, i.SucursalID); err != nil {
			return err
		}
		if i.AnuladoEn.Valid {
			return ErrYaAnulado
		}
		if _, err := Registrar(ctx, q, Movimiento{
			ProveedorID: prov, SucursalID: i.SucursalID, Medio: i.Medio, CuentaBancariaID: ptrInt(i.CuentaBancariaID),
			Valor: -i.Valor, Origen: OrigenAnulacionIngreso, Fecha: fecha.Hoy(), UsuarioID: actor.UsuarioID, IngresoID: &id,
		}); err != nil {
			return err
		}
		if err := q.AnularIngresoCaja(ctx, db.AnularIngresoCajaParams{
			ID: id, UsuarioID: pgtype.Int8{Int64: actor.UsuarioID, Valid: true}, Motivo: texto(motivo),
		}); err != nil {
			return err
		}
		s.evento(ctx, q, actor, auditoria.IngresoAnulado, "ingreso_caja", id, m, map[string]any{"valor": i.Valor, "motivo": motivo})
		return nil
	})
}

// ---------------------------------------------------------------------------
// Traslados (D17)
// ---------------------------------------------------------------------------

type NuevoTraslado struct {
	SucursalID       *int64 `json:"sucursal_id"`
	CuentaBancariaID int64  `json:"cuenta_bancaria_id"`
	Sentido          string `json:"sentido"` // consignacion: de la caja al banco; retiro: del banco a la caja
	Valor            int64  `json:"valor"`
	Nota             string `json:"nota"`
}

// CrearTraslado: dos movimientos en la misma transacción, uno en el efectivo
// y el contrario en la cuenta. Un error se corrige con el traslado contrario.
func (s *Service) CrearTraslado(ctx context.Context, actor auth.Sesion, in NuevoTraslado, m auth.Meta) (int64, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return 0, err
	}
	suc, err := sucursales.Resolver(ctx, s.q, actor, in.SucursalID)
	if err != nil {
		return 0, err
	}
	signoEfectivo := int64(0)
	switch in.Sentido {
	case "consignacion":
		signoEfectivo = -1
	case "retiro":
		signoEfectivo = 1
	default:
		return 0, validacion.Nuevo("sentido", "Elige si consignas al banco o retiras del banco")
	}
	if in.Valor <= 0 || in.Valor > valorMaximo {
		return 0, validacion.Nuevo("valor", "Escribe el valor")
	}
	nota, err := validacion.Texto("nota", in.Nota, maxNota, false)
	if err != nil {
		return 0, err
	}
	var id int64
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		t, err := q.TurnoAbiertoParaEscribir(ctx, suc)
		if database.NoEncontrado(err) {
			return ErrCajaCerrada
		}
		if err != nil {
			return err
		}
		id, err = q.CrearTraslado(ctx, db.CrearTrasladoParams{
			ProveedorID: prov, SucursalID: suc, TurnoID: t.ID, CuentaBancariaID: in.CuentaBancariaID,
			Sentido: in.Sentido, Valor: in.Valor, Nota: texto(nota), CreadoPor: actor.UsuarioID,
		})
		if err != nil {
			return err
		}
		base := Movimiento{
			ProveedorID: prov, SucursalID: suc, Origen: OrigenTraslado, Fecha: fecha.Hoy(), UsuarioID: actor.UsuarioID, TrasladoID: &id,
		}
		efectivo, banco := base, base
		efectivo.Medio, efectivo.Valor = Efectivo, signoEfectivo*in.Valor
		banco.Medio, banco.CuentaBancariaID, banco.Valor = Transferencia, &in.CuentaBancariaID, -signoEfectivo*in.Valor
		// La cuenta primero: si no es de la sucursal, el error habla de la cuenta.
		if _, err := Registrar(ctx, q, banco); err != nil {
			return err
		}
		if _, err := Registrar(ctx, q, efectivo); err != nil {
			return err
		}
		s.evento(ctx, q, actor, auditoria.TrasladoCaja, "traslado_caja", id, m, map[string]any{
			"sentido": in.Sentido, "valor": in.Valor, "cuenta_bancaria_id": in.CuentaBancariaID,
		})
		return nil
	})
	return id, err
}

// ---------------------------------------------------------------------------
// Saldo inicial de una cuenta bancaria (D11)
// ---------------------------------------------------------------------------

type NuevoSaldoInicial struct {
	SucursalID *int64 `json:"sucursal_id"` // de una cuenta compartida: dónde queda anotado (sin ella, la principal)
	Fecha      string `json:"fecha"`
	Valor      int64  `json:"valor"` // puede ser negativo (sobregiro)
}

func (s *Service) SaldoInicial(ctx context.Context, actor auth.Sesion, cuentaID int64, in NuevoSaldoInicial, m auth.Meta) error {
	prov, err := cuentaDe(actor)
	if err != nil {
		return err
	}
	cb, err := s.q.CuentaBancariaDeCuenta(ctx, db.CuentaBancariaDeCuentaParams{ID: cuentaID, ProveedorID: prov})
	if database.NoEncontrado(err) {
		return auth.ErrNoEncontrado
	}
	if err != nil {
		return err
	}
	pedida := in.SucursalID
	if cb.SucursalID.Valid {
		pedida = &cb.SucursalID.Int64
	}
	suc, err := sucursales.Resolver(ctx, s.q, actor, pedida)
	if err != nil {
		return err
	}
	if in.Valor == 0 || in.Valor > valorMaximo || in.Valor < -valorMaximo {
		return validacion.Nuevo("valor", "Escribe el saldo de la cuenta en esa fecha")
	}
	f, err := time.Parse(time.DateOnly, in.Fecha)
	if err != nil || f.After(fecha.Hoy()) {
		return validacion.Nuevo("fecha", "Escribe la fecha del saldo (hoy o antes)")
	}
	return database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		_, err := Registrar(ctx, q, Movimiento{
			ProveedorID: prov, SucursalID: suc, Medio: Transferencia, CuentaBancariaID: &cuentaID, Valor: in.Valor,
			Origen: OrigenSaldoInicial, Fecha: f, UsuarioID: actor.UsuarioID,
		})
		if violaUnico(err, "movimientos_caja_saldo_inicial_idx") {
			return ErrSaldoInicial
		}
		if err != nil {
			return err
		}
		s.evento(ctx, q, actor, auditoria.SaldoInicialCuenta, "cuenta_bancaria", cuentaID, m, map[string]any{
			"valor": in.Valor, "fecha": in.Fecha,
		})
		return nil
	})
}

// ---------------------------------------------------------------------------
// Categorías de egreso
// ---------------------------------------------------------------------------

type Categoria struct {
	ID     int64  `json:"id"`
	Nombre string `json:"nombre"`
	Activa bool   `json:"activa"`
}

func (s *Service) Categorias(ctx context.Context, actor auth.Sesion) ([]Categoria, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return nil, err
	}
	filas, err := s.q.ListarCategoriasEgreso(ctx, prov)
	if err != nil {
		return nil, err
	}
	res := make([]Categoria, 0, len(filas))
	for _, f := range filas {
		res = append(res, Categoria{ID: f.ID, Nombre: f.Nombre, Activa: f.Activa})
	}
	return res, nil
}

func (s *Service) CrearCategoria(ctx context.Context, actor auth.Sesion, nombre string) (Categoria, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return Categoria{}, err
	}
	nombre, err = validacion.Texto("nombre", nombre, maxCategoria, true)
	if err != nil {
		return Categoria{}, validacion.Nuevo("nombre", "Escribe el nombre de la categoría")
	}
	id, err := s.q.CrearCategoriaEgreso(ctx, db.CrearCategoriaEgresoParams{ProveedorID: prov, Nombre: nombre})
	if violaUnico(err, "categorias_egreso_nombre_idx") {
		return Categoria{}, ErrCategoriaExiste
	}
	if err != nil {
		return Categoria{}, err
	}
	return Categoria{ID: id, Nombre: nombre, Activa: true}, nil
}

func (s *Service) EditarCategoria(ctx context.Context, actor auth.Sesion, id int64, nombre string, activa bool) (Categoria, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return Categoria{}, err
	}
	nombre, err = validacion.Texto("nombre", nombre, maxCategoria, true)
	if err != nil {
		return Categoria{}, validacion.Nuevo("nombre", "Escribe el nombre de la categoría")
	}
	n, err := s.q.EditarCategoriaEgreso(ctx, db.EditarCategoriaEgresoParams{Nombre: nombre, Activa: activa, ID: id, ProveedorID: prov})
	if violaUnico(err, "categorias_egreso_nombre_idx") {
		return Categoria{}, ErrCategoriaExiste
	}
	if err != nil {
		return Categoria{}, err
	}
	if n == 0 {
		return Categoria{}, auth.ErrNoEncontrado
	}
	return Categoria{ID: id, Nombre: nombre, Activa: activa}, nil
}
