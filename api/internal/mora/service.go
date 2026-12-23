package mora

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/facturacion"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/fecha"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

const (
	maxMotivo  = 500
	porPagina  = 50
	maxLote    = 100
	intervalo  = time.Hour
	tasaMaxima = 1000 // 10 % mensual: muy por encima de cualquier usura
)

var (
	ErrSoloCuenta     = errors.New("la mora es de cada distribuidora")
	ErrNoPropuesto    = errors.New("el interés ya se aprobó o se descartó")
	ErrSoloPlataforma = errors.New("la tasa de usura la registra la plataforma")
	ErrSinUsura       = validacion.Nuevo("tasa_mora_mensual", "Todavía no hay tasa de usura registrada: sin ella no se pueden cobrar intereses")
)

type Service struct {
	pool  *pgxpool.Pool
	q     *db.Queries
	audit *auditoria.Registrador
	fac   *facturacion.Service
	log   *slog.Logger
}

func NuevoService(pool *pgxpool.Pool, audit *auditoria.Registrador, fac *facturacion.Service, log *slog.Logger) *Service {
	return &Service{pool: pool, q: db.New(pool), audit: audit, fac: fac, log: log}
}

func cuentaDe(actor auth.Sesion) (int64, error) {
	if actor.ProveedorID == nil {
		return 0, ErrSoloCuenta
	}
	return *actor.ProveedorID, nil
}

func (s *Service) evento(ctx context.Context, q *db.Queries, actor auth.Sesion, prov *int64, accion, entidad string, id int64, m auth.Meta, datos map[string]any) {
	s.audit.RegistrarCon(ctx, q, auditoria.Evento{
		UsuarioID: &actor.UsuarioID, ProveedorID: prov, Accion: accion, Entidad: entidad, EntidadID: &id,
		IP: m.IP, UserAgent: m.UserAgent, Datos: datos,
	})
}

func diaISO(t time.Time) string { return t.Format(time.DateOnly) }

func ptrFecha(d pgtype.Date) *time.Time {
	if !d.Valid {
		return nil
	}
	return &d.Time
}

// ---------------------------------------------------------------------------
// Tasa de usura (D2): la registra el superadmin cada mes
// ---------------------------------------------------------------------------

type Usura struct {
	VigenteDesde time.Time `json:"vigente_desde"`
	TasaEA       int32     `json:"tasa_ea"`      // centésimas de punto efectivo anual
	TasaMensual  int32     `json:"tasa_mensual"` // su equivalente mensual (el tope de la mora)
	CreadoPor    string    `json:"creado_por,omitempty"`
}

// usuraMensual: el tope mensual vigente hoy (nil si no hay usura registrada).
func usuraMensual(ctx context.Context, q *db.Queries, hoy time.Time) (*int32, error) {
	u, err := q.UsuraVigente(ctx, pgtype.Date{Time: hoy, Valid: true})
	if database.NoEncontrado(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	m := UsuraMensual(u.TasaEa)
	return &m, nil
}

func (s *Service) Usuras(ctx context.Context) ([]Usura, error) {
	filas, err := s.q.ListarUsura(ctx)
	if err != nil {
		return nil, err
	}
	res := make([]Usura, 0, len(filas))
	for _, f := range filas {
		res = append(res, Usura{VigenteDesde: f.VigenteDesde.Time, TasaEA: f.TasaEa, TasaMensual: UsuraMensual(f.TasaEa), CreadoPor: f.CreadoPor})
	}
	return res, nil
}

func (s *Service) RegistrarUsura(ctx context.Context, actor auth.Sesion, desde string, tasaEA int32, m auth.Meta) error {
	if actor.Rol != db.RolUsuarioSuperadmin {
		return ErrSoloPlataforma
	}
	f, err := time.Parse(time.DateOnly, desde)
	if err != nil {
		return validacion.Nuevo("vigente_desde", "Fecha inválida")
	}
	if tasaEA < 1 || tasaEA > 20_000 {
		return validacion.Nuevo("tasa_ea", "Escribe la tasa efectiva anual certificada (por ejemplo, 25,02 %)")
	}
	return database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		if err := q.RegistrarUsura(ctx, db.RegistrarUsuraParams{
			VigenteDesde: pgtype.Date{Time: f, Valid: true}, TasaEa: tasaEA, CreadoPor: actor.UsuarioID,
		}); err != nil {
			return err
		}
		s.evento(ctx, q, actor, nil, auditoria.UsuraRegistrada, "tasa_usura", 0, m, map[string]any{"desde": desde, "tasa_ea": tasaEA})
		return nil
	})
}

// ---------------------------------------------------------------------------
// Configuración por sucursal (D1) y tasa del cliente
// ---------------------------------------------------------------------------

type ConfigSucursal struct {
	SucursalID             int64  `json:"sucursal_id"`
	Sucursal               string `json:"sucursal"`
	Activa                 bool   `json:"activa"`
	TasaMoraMensual        int32  `json:"tasa_mora_mensual"`
	DiasPerdidaBono        int32  `json:"dias_perdida_bono"`
	FotoEntregaObligatoria bool   `json:"foto_entrega_obligatoria"`
}

type ConfigMora struct {
	Usura      *Usura           `json:"usura"` // la vigente hoy (null = sin registrar)
	Sucursales []ConfigSucursal `json:"sucursales"`
}

func (s *Service) Config(ctx context.Context, actor auth.Sesion) (ConfigMora, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return ConfigMora{}, err
	}
	res := ConfigMora{Sucursales: []ConfigSucursal{}}
	u, err := s.q.UsuraVigente(ctx, pgtype.Date{Time: fecha.Hoy(), Valid: true})
	if err == nil {
		res.Usura = &Usura{VigenteDesde: u.VigenteDesde.Time, TasaEA: u.TasaEa, TasaMensual: UsuraMensual(u.TasaEa)}
	} else if !database.NoEncontrado(err) {
		return res, err
	}
	filas, err := s.q.ConfigMoraSucursales(ctx, prov)
	if err != nil {
		return res, err
	}
	for _, f := range filas {
		res.Sucursales = append(res.Sucursales, ConfigSucursal{
			SucursalID: f.ID, Sucursal: f.Nombre, Activa: f.Activa, TasaMoraMensual: f.TasaMoraMensual,
			DiasPerdidaBono: f.DiasPerdidaBono, FotoEntregaObligatoria: f.FotoEntregaObligatoria,
		})
	}
	return res, nil
}

// validarTasa: una tasa mayor que cero exige la usura registrada y no la supera.
func validarTasa(ctx context.Context, q *db.Queries, tasa int32) error {
	if tasa < 0 || tasa > tasaMaxima {
		return validacion.Nuevo("tasa_mora_mensual", "La tasa va entre 0 % y 10 % mensual")
	}
	if tasa == 0 {
		return nil
	}
	u, err := usuraMensual(ctx, q, fecha.Hoy())
	if err != nil {
		return err
	}
	if u == nil {
		return ErrSinUsura
	}
	if tasa > *u {
		return validacion.Nuevof("tasa_mora_mensual", "La tasa supera la de usura vigente (%s mensual)", porcentaje(*u))
	}
	return nil
}

// porcentaje: 187 → "1,87 %".
func porcentaje(c int32) string { return fmt.Sprintf("%d,%02d %%", c/100, c%100) }

type DatosSucursal struct {
	TasaMoraMensual        int32 `json:"tasa_mora_mensual"`
	DiasPerdidaBono        int32 `json:"dias_perdida_bono"`
	FotoEntregaObligatoria bool  `json:"foto_entrega_obligatoria"`
}

func (s *Service) ConfigurarSucursal(ctx context.Context, actor auth.Sesion, sucursal int64, in DatosSucursal, m auth.Meta) error {
	prov, err := cuentaDe(actor)
	if err != nil {
		return err
	}
	if in.DiasPerdidaBono < 0 || in.DiasPerdidaBono > 365 {
		return validacion.Nuevo("dias_perdida_bono", "Los días van entre 0 (no se pierde) y 365")
	}
	return database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		if err := validarTasa(ctx, q, in.TasaMoraMensual); err != nil {
			return err
		}
		n, err := q.ConfigurarMoraSucursal(ctx, db.ConfigurarMoraSucursalParams{
			ID: sucursal, ProveedorID: prov, TasaMoraMensual: in.TasaMoraMensual, DiasPerdidaBono: in.DiasPerdidaBono,
			FotoEntregaObligatoria: in.FotoEntregaObligatoria,
		})
		if err != nil {
			return err
		}
		if n == 0 {
			return auth.ErrNoEncontrado
		}
		s.evento(ctx, q, actor, &prov, auditoria.MoraSucursal, "sucursal", sucursal, m, map[string]any{
			"tasa_mora_mensual": in.TasaMoraMensual, "dias_perdida_bono": in.DiasPerdidaBono, "foto_obligatoria": in.FotoEntregaObligatoria,
		})
		return nil
	})
}

type TasaCliente struct {
	TasaPropia    *int32 `json:"tasa_propia"` // null = la de la sucursal
	TasaSucursal  int32  `json:"tasa_sucursal"`
	TasaAplicable int32  `json:"tasa_aplicable"`
}

func (s *Service) Tasa(ctx context.Context, actor auth.Sesion, cliente, sucursal int64) (TasaCliente, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return TasaCliente{}, err
	}
	if _, err := actor.SucursalesVisibles(&sucursal); err != nil {
		return TasaCliente{}, auth.ErrNoEncontrado
	}
	t, err := s.q.TasaMoraCliente(ctx, db.TasaMoraClienteParams{ClienteID: cliente, SucursalID: sucursal, ProveedorID: prov})
	if database.NoEncontrado(err) {
		return TasaCliente{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return TasaCliente{}, err
	}
	res := TasaCliente{TasaSucursal: t.TasaSucursal, TasaAplicable: t.TasaSucursal}
	if t.TasaMoraMensual.Valid {
		res.TasaPropia, res.TasaAplicable = &t.TasaMoraMensual.Int32, t.TasaMoraMensual.Int32
	}
	return res, nil
}

func (s *Service) FijarTasa(ctx context.Context, actor auth.Sesion, cliente, sucursal int64, tasa *int32, m auth.Meta) (TasaCliente, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return TasaCliente{}, err
	}
	if _, err := actor.SucursalesVisibles(&sucursal); err != nil {
		return TasaCliente{}, auth.ErrNoEncontrado
	}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		valor := pgtype.Int4{}
		if tasa != nil {
			if err := validarTasa(ctx, q, *tasa); err != nil {
				return err
			}
			valor = pgtype.Int4{Int32: *tasa, Valid: true}
		}
		n, err := q.FijarTasaMoraCliente(ctx, db.FijarTasaMoraClienteParams{
			TasaMoraMensual: valor, ClienteID: cliente, SucursalID: sucursal, ProveedorID: prov,
		})
		if err != nil {
			return err
		}
		if n == 0 {
			return auth.ErrNoEncontrado
		}
		s.evento(ctx, q, actor, &prov, auditoria.TasaMoraCliente, "cliente", cliente, m, map[string]any{"sucursal_id": sucursal, "tasa": tasa})
		return nil
	})
	if err != nil {
		return TasaCliente{}, err
	}
	return s.Tasa(ctx, actor, cliente, sucursal)
}

// ---------------------------------------------------------------------------
// La tarea: propuestas de intereses (D4) y pérdida de bonos (D6)
// ---------------------------------------------------------------------------

type Resultado struct {
	Propuestas   int `json:"propuestas"`     // cuentas con intereses por aprobar recalculados
	BonosPerdido int `json:"bonos_perdidos"` // cuentas que perdieron su bono
}

// Calcular recalcula las propuestas de intereses hasta ayer y registra la
// pérdida de bonos (de una cuenta o de todas). Es idempotente: correrla dos
// veces el mismo día deja lo mismo. Si otra instancia la está corriendo, no hace nada.
func (s *Service) Calcular(ctx context.Context, prov *int64) (Resultado, error) {
	var res Resultado
	err := database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		libre, err := q.CandadoMora(ctx)
		if err != nil || !libre {
			return err
		}
		hoy := fecha.Hoy()
		if res.Propuestas, err = proponer(ctx, q, hoy, prov); err != nil {
			return err
		}
		res.BonosPerdido, err = perderBonos(ctx, q, hoy, prov)
		return err
	})
	return res, err
}

func proponer(ctx context.Context, q *db.Queries, hoy time.Time, prov *int64) (int, error) {
	usura, err := usuraMensual(ctx, q, hoy)
	if err != nil || usura == nil {
		return 0, err // sin usura no se calcula nada (D2)
	}
	hasta := hoy.AddDate(0, 0, -1) // hoy todavía puede pagar (D3)
	filtro := pgtype.Int8{}
	if prov != nil {
		filtro = pgtype.Int8{Int64: *prov, Valid: true}
	}
	cuentas, err := q.CuentasParaMora(ctx, db.CuentasParaMoraParams{Hasta: pgtype.Date{Time: hasta, Valid: true}, ProveedorID: filtro})
	if err != nil {
		return 0, err
	}
	n := 0
	for _, c := range cuentas {
		desde := Desde(c.VenceEn.Time, ptrFecha(c.UltimoHasta), c.Origen == "saldo_inicial", c.Creada.Time)
		if desde.After(hasta) {
			continue
		}
		filas, err := q.MovimientosParaMora(ctx, c.ID)
		if err != nil {
			return n, err
		}
		movs := make([]Movimiento, len(filas))
		for i, f := range filas {
			movs[i] = Movimiento{Dia: f.Dia.Time, Monto: f.Monto}
		}
		tasa := TasaEfectiva(c.Tasa, *usura)
		valor, dias := Intereses(c.Total, movs, desde, hasta, tasa)
		if err := q.GuardarPropuestaInteres(ctx, db.GuardarPropuestaInteresParams{
			ProveedorID: c.ProveedorID, SucursalID: c.SucursalID, ClienteID: c.ClienteID, CuentaID: c.ID,
			Desde: pgtype.Date{Time: desde, Valid: true}, Hasta: pgtype.Date{Time: hasta, Valid: true},
			Dias: dias, Valor: valor, TasaMensual: tasa,
		}); err != nil {
			return n, err
		}
		if valor == 0 {
			if err := q.BorrarPropuestaVacia(ctx, c.ID); err != nil {
				return n, err
			}
			continue
		}
		n++
	}
	return n, nil
}

// perderBonos: a los N días vencida (N de la sucursal), la cuenta pierde el
// bono ganado con su pedido, hasta donde alcance, una sola vez (D6).
func perderBonos(ctx context.Context, q *db.Queries, hoy time.Time, prov *int64) (int, error) {
	filtro := pgtype.Int8{}
	if prov != nil {
		filtro = pgtype.Int8{Int64: *prov, Valid: true}
	}
	cuentas, err := q.CuentasParaPerdidaBono(ctx, db.CuentasParaPerdidaBonoParams{Hoy: pgtype.Date{Time: hoy, Valid: true}, ProveedorID: filtro})
	if err != nil {
		return 0, err
	}
	for _, c := range cuentas {
		lotes, err := q.LotesDeSubpedido(ctx, c.PedidoProveedorID)
		if err != nil {
			return 0, err
		}
		dias := int(hoy.Sub(c.VenceEn.Time).Hours() / 24)
		for _, l := range lotes {
			if err := q.ReducirLote(ctx, db.ReducirLoteParams{ID: l.ID, Monto: l.MontoDisponible}); err != nil {
				return 0, err
			}
			if err := q.RegistrarMovimientoBilletera(ctx, db.RegistrarMovimientoBilleteraParams{
				ProveedorID: c.ProveedorID, SucursalID: c.SucursalID, ClienteID: c.ClienteID,
				Tipo: db.TipoMovimientoBilleteraPerdidaPorMora, Monto: -l.MontoDisponible,
				BonoID: pgtype.Int8{Int64: l.ID, Valid: true}, PedidoProveedorID: c.PedidoProveedorID,
				Nota: pgtype.Text{String: fmt.Sprintf("Se perdió por mora: el pedido lleva %d días vencido", dias), Valid: true},
			}); err != nil {
				return 0, err
			}
		}
		if err := q.MarcarBonoPerdido(ctx, c.ID); err != nil {
			return 0, err
		}
	}
	return len(cuentas), nil
}

// Trabajar corre la tarea al arrancar y cada hora hasta que ctx se cancele.
func (s *Service) Trabajar(ctx context.Context) {
	correr := func() {
		r, err := s.Calcular(ctx, nil)
		switch {
		case err != nil && ctx.Err() == nil:
			s.log.Error("mora", "error", err)
		case r.BonosPerdido > 0:
			s.log.Info("bonos perdidos por mora", "cuentas", r.BonosPerdido)
		}
	}
	correr()
	t := time.NewTicker(intervalo)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			correr()
		}
	}
}

// ---------------------------------------------------------------------------
// Intereses por aprobar (D5)
// ---------------------------------------------------------------------------

type Interes struct {
	ID              int64      `json:"id"`
	SucursalID      int64      `json:"sucursal_id"`
	Sucursal        string     `json:"sucursal"`
	ClienteID       int64      `json:"cliente_id"`
	Cliente         string     `json:"cliente"`
	CuentaID        int64      `json:"cuenta_id"`
	Origen          string     `json:"origen"` // de la cuenta: pedido | saldo_inicial | factura | nota_debito
	PedidoID        *int64     `json:"pedido_id"`
	NumeroExterno   *string    `json:"numero_externo"`
	VenceEn         *time.Time `json:"vence_en"`
	SaldoCuenta     int64      `json:"saldo_cuenta"`
	Desde           time.Time  `json:"desde"`
	Hasta           time.Time  `json:"hasta"`
	Dias            int32      `json:"dias"`
	Valor           int64      `json:"valor"`
	TasaMensual     int32      `json:"tasa_mensual"`
	Estado          string     `json:"estado"` // propuesto | aprobado | descartado
	DocumentoID     *int64     `json:"documento_id"`
	DocumentoNumero *string    `json:"documento_numero"`
	MotivoDescarte  *string    `json:"motivo_descarte"`
	ResueltoEn      *time.Time `json:"resuelto_en"`
	ResueltoPor     *string    `json:"resuelto_por"`
}

type ListaIntereses struct {
	Filas  []Interes `json:"filas"`
	Total  int32     `json:"total"`
	Pagina int32     `json:"pagina"`
}

func ptrTexto(t pgtype.Text) *string {
	if !t.Valid {
		return nil
	}
	return &t.String
}

func ptrInt8(v pgtype.Int8) *int64 {
	if !v.Valid {
		return nil
	}
	return &v.Int64
}

func (s *Service) Listar(ctx context.Context, actor auth.Sesion, sucursal *int64, estado string, pagina int32) (ListaIntereses, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return ListaIntereses{}, err
	}
	ids, err := actor.SucursalesVisibles(sucursal)
	if err != nil {
		return ListaIntereses{}, err
	}
	if estado != "aprobado" && estado != "descartado" {
		estado = "propuesto"
	}
	pagina = max(pagina, 1)
	filas, err := s.q.ListarIntereses(ctx, db.ListarInteresesParams{
		ProveedorID: prov, SucursalIds: ids, Estado: pgtype.Text{String: estado, Valid: true},
		Limite: porPagina, Desplazamiento: (pagina - 1) * porPagina,
	})
	if err != nil {
		return ListaIntereses{}, err
	}
	res := ListaIntereses{Filas: make([]Interes, 0, len(filas)), Pagina: pagina}
	for _, f := range filas {
		res.Total = f.TotalFilas
		i := Interes{
			ID: f.ID, SucursalID: f.SucursalID, Sucursal: f.Sucursal, ClienteID: f.ClienteID, Cliente: f.RazonSocial,
			CuentaID: f.CuentaID, Origen: f.Origen, PedidoID: ptrInt8(f.PedidoID), NumeroExterno: ptrTexto(f.NumeroExterno),
			VenceEn: ptrFecha(f.VenceEn), SaldoCuenta: f.SaldoCuenta, Desde: f.Desde.Time, Hasta: f.Hasta.Time, Dias: f.Dias,
			Valor: f.Valor, TasaMensual: f.TasaMensual, Estado: f.Estado, DocumentoID: ptrInt8(f.DocumentoID),
			DocumentoNumero: ptrTexto(f.DocumentoNumero), MotivoDescarte: ptrTexto(f.MotivoDescarte), ResueltoPor: ptrTexto(f.ResueltoPor),
		}
		if f.ResueltoEn.Valid {
			i.ResueltoEn = &f.ResueltoEn.Time
		}
		res.Filas = append(res.Filas, i)
	}
	return res, nil
}

// Aprobado: cómo se cobró un interés.
type Aprobado struct {
	ID          int64  `json:"id"`
	Valor       int64  `json:"valor"`
	DocumentoID *int64 `json:"documento_id"` // la nota débito, si la venta tenía factura de producción
}

// Aprobar cobra un interés propuesto: con factura de producción, una nota
// débito concepto 1 que sube la cuenta al validarse; sin factura, un
// movimiento "intereses" en la misma cuenta (D5).
func (s *Service) Aprobar(ctx context.Context, actor auth.Sesion, id int64, m auth.Meta) (Aprobado, error) {
	prov, err := cuentaDe(actor)
	if err != nil {
		return Aprobado{}, err
	}
	var i db.InteresParaResolverRow
	factura := int64(0)
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		var err error
		i, err = q.InteresParaResolver(ctx, id)
		if database.NoEncontrado(err) || (err == nil && i.ProveedorID != prov) {
			return auth.ErrNoEncontrado
		}
		if err != nil {
			return err
		}
		if _, err := actor.SucursalesVisibles(&i.SucursalID); err != nil {
			return auth.ErrNoEncontrado
		}
		if i.Estado != "propuesto" {
			return ErrNoPropuesto
		}
		if i.Valor <= 0 {
			return validacion.Nuevo("valor", "No hay intereses que cobrar en este periodo")
		}
		f, err := q.FacturaDeCuenta(ctx, db.FacturaDeCuentaParams{DocumentoID: i.CuentaDocumentoID, SubpedidoID: i.PedidoProveedorID})
		if err == nil {
			factura = f
		} else if !database.NoEncontrado(err) {
			return err
		}
		if err := q.ResolverInteres(ctx, db.ResolverInteresParams{
			ID: id, Estado: "aprobado", ResueltoPor: pgtype.Int8{Int64: actor.UsuarioID, Valid: true},
		}); err != nil {
			return err
		}
		if factura == 0 {
			// Sin factura: sube la misma cuenta, serializado con el resto de la cartera del cliente.
			if err := q.BloquearCarteraCliente(ctx, db.BloquearCarteraClienteParams{SucursalID: int32(i.SucursalID), ClienteID: int32(i.ClienteID)}); err != nil {
				return err
			}
			if err := q.CrearMovimientoIntereses(ctx, db.CrearMovimientoInteresesParams{
				CuentaID: i.CuentaID, Monto: i.Valor, InteresID: pgtype.Int8{Int64: id, Valid: true},
				CreadoPor: pgtype.Int8{Int64: actor.UsuarioID, Valid: true},
			}); err != nil {
				return err
			}
		}
		s.evento(ctx, q, actor, &prov, auditoria.InteresAprobado, "interes_mora", id, m, map[string]any{
			"cuenta_id": i.CuentaID, "valor": i.Valor, "desde": diaISO(i.Desde.Time), "hasta": diaISO(i.Hasta.Time), "con_factura": factura != 0,
		})
		return nil
	})
	if err != nil {
		return Aprobado{}, err
	}
	res := Aprobado{ID: id, Valor: i.Valor}
	if factura == 0 {
		return res, nil
	}
	// Con factura: la nota débito se emite aparte (Factus), ya con el interés tomado.
	d, err := s.fac.NotaIntereses(ctx, actor, factura, i.Valor, diaISO(i.Desde.Time), diaISO(i.Hasta.Time), m)
	if err != nil {
		if e := s.q.ReabrirInteres(ctx, id); e != nil {
			s.log.Error("reabrir interés", "interes", id, "error", e)
		}
		return Aprobado{}, err
	}
	if err := s.q.FijarDocumentoInteres(ctx, db.FijarDocumentoInteresParams{ID: id, DocumentoID: pgtype.Int8{Int64: d.ID, Valid: true}}); err != nil {
		return Aprobado{}, err
	}
	res.DocumentoID = &d.ID
	return res, nil
}

// AprobarVarios aprueba uno por uno; devuelve los aprobados y el primer error.
func (s *Service) AprobarVarios(ctx context.Context, actor auth.Sesion, ids []int64, m auth.Meta) ([]Aprobado, error) {
	if len(ids) == 0 || len(ids) > maxLote {
		return nil, validacion.Nuevof("ids", "Elige entre 1 y %d intereses", maxLote)
	}
	res := []Aprobado{}
	for _, id := range ids {
		a, err := s.Aprobar(ctx, actor, id, m)
		if err != nil {
			return res, err
		}
		res = append(res, a)
	}
	return res, nil
}

// Descartar deja el periodo cubierto: no vuelve a proponerse (D5).
func (s *Service) Descartar(ctx context.Context, actor auth.Sesion, id int64, motivo string, m auth.Meta) error {
	prov, err := cuentaDe(actor)
	if err != nil {
		return err
	}
	motivo, err = validacion.Texto("motivo", motivo, maxMotivo, true)
	if err != nil {
		return validacion.Nuevo("motivo", "Escribe por qué no se cobran estos intereses")
	}
	return database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		i, err := q.InteresParaResolver(ctx, id)
		if database.NoEncontrado(err) || (err == nil && i.ProveedorID != prov) {
			return auth.ErrNoEncontrado
		}
		if err != nil {
			return err
		}
		if _, err := actor.SucursalesVisibles(&i.SucursalID); err != nil {
			return auth.ErrNoEncontrado
		}
		if i.Estado != "propuesto" {
			return ErrNoPropuesto
		}
		if err := q.ResolverInteres(ctx, db.ResolverInteresParams{
			ID: id, Estado: "descartado", MotivoDescarte: pgtype.Text{String: motivo, Valid: true},
			ResueltoPor: pgtype.Int8{Int64: actor.UsuarioID, Valid: true},
		}); err != nil {
			return err
		}
		s.evento(ctx, q, actor, &prov, auditoria.InteresDescartado, "interes_mora", id, m, map[string]any{"valor": i.Valor, "motivo": motivo})
		return nil
	})
}
