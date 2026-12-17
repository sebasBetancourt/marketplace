// Package clientes: "Mis clientes" de cada distribuidora en el dashboard.
//
// Una ferretería (tabla clientes) es la misma para todas las distribuidoras.
// Lo que decide quién la ve es proveedor_clientes: se llena sola cuando la
// ferretería le envía un pedido a una distribuidora, o a mano cuando la
// distribuidora la registra. El superadmin ve todas.
package clientes

import (
	"context"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
	"github.com/sebasBetancourt/marketplace/api/internal/sucursales"
)

const (
	maxRazonSocial = 200
	maxNIT         = 30
	maxCiudad      = 100
	maxDireccion   = 300
	maxEmail       = 254
)

type Service struct {
	pool  *pgxpool.Pool
	q     *db.Queries
	auth  *auth.Service
	audit *auditoria.Registrador
}

func NuevoService(pool *pgxpool.Pool, authSvc *auth.Service, audit *auditoria.Registrador) *Service {
	return &Service{pool: pool, q: db.New(pool), auth: authSvc, audit: audit}
}

// alcance: la distribuidora de la sesión, o todas (superadmin).
func alcance(actor auth.Sesion) (pgtype.Int8, error) {
	if actor.ProveedorID != nil {
		return pgtype.Int8{Int64: *actor.ProveedorID, Valid: true}, nil
	}
	if actor.Rol == db.RolUsuarioSuperadmin {
		return pgtype.Int8{}, nil
	}
	return pgtype.Int8{}, auth.ErrNoEncontrado
}

type Cliente struct {
	ID             int64             `json:"id"`
	RazonSocial    string            `json:"razon_social"`
	NIT            *string           `json:"nit"`
	Ciudad         string            `json:"ciudad"`
	Telefono       string            `json:"telefono"`
	Email          *string           `json:"email"`
	Estado         db.EstadoCliente  `json:"estado"`
	CreadoEn       time.Time         `json:"creado_en"`
	Origen         *db.OrigenCliente `json:"origen"` // null para el superadmin
	Pedidos        int64             `json:"pedidos"`
	UltimoPedidoEn *time.Time        `json:"ultimo_pedido_en"`
	TieneCuenta    bool              `json:"tiene_cuenta"`
	Sucursales     []string          `json:"sucursales"` // donde es cliente (las visibles)
	// Condiciones en la sucursal elegida o, en "Todas", en las visibles: a
	// crédito si lo está en alguna, el plazo más corto y bloqueado si lo está en alguna.
	FormaPago      string `json:"forma_pago"`
	PlazoDias      *int32 `json:"plazo_dias"`
	Bloqueado      bool   `json:"bloqueado"`
	FiscalCompleto bool   `json:"fiscal_completo"`
}

type Filtro struct {
	SucursalID *int64 // la elegida en el selector del panel
	Busqueda   string
	Origen     *db.OrigenCliente
	// Solo los que están a crédito, bloqueados o con datos fiscales incompletos.
	Credito          bool
	Bloqueado        bool
	FiscalIncompleto bool
	Limite           int32
	Desde            int32
}

func (s *Service) Listar(ctx context.Context, actor auth.Sesion, f Filtro) ([]Cliente, int64, error) {
	prov, err := alcance(actor)
	if err != nil {
		return nil, 0, err
	}
	texto, err := validacion.Texto("q", f.Busqueda, 100, false)
	if err != nil {
		return nil, 0, err
	}
	busqueda := pgtype.Text{String: validacion.EscaparLike(texto), Valid: texto != ""}
	sucursales, err := actor.SucursalesVisibles(f.SucursalID)
	if err != nil {
		return []Cliente{}, 0, nil
	}
	origen := db.NullOrigenCliente{}
	// El origen es de la relación con una distribuidora: para el superadmin no aplica.
	if f.Origen != nil && prov.Valid {
		origen = db.NullOrigenCliente{OrigenCliente: *f.Origen, Valid: true}
	}
	filas, err := s.q.ListarClientes(ctx, db.ListarClientesParams{
		ProveedorID: prov, SucursalIds: sucursales, Origen: origen, Busqueda: busqueda,
		SoloCredito: f.Credito, SoloBloqueados: f.Bloqueado, FiscalIncompleto: f.FiscalIncompleto,
		Limite: f.Limite, Desplazamiento: f.Desde,
	})
	if err != nil {
		return nil, 0, err
	}
	total, err := s.q.ContarClientes(ctx, db.ContarClientesParams{
		ProveedorID: prov, SucursalIds: sucursales, Origen: origen, Busqueda: busqueda,
		SoloCredito: f.Credito, SoloBloqueados: f.Bloqueado, FiscalIncompleto: f.FiscalIncompleto,
	})
	if err != nil {
		return nil, 0, err
	}
	res := make([]Cliente, len(filas))
	for i, c := range filas {
		res[i] = Cliente{
			ID: c.ID, RazonSocial: c.RazonSocial, NIT: ptrTexto(c.Nit), Ciudad: c.Ciudad, Telefono: c.Telefono,
			Email: ptrTexto(c.Email), Estado: c.Estado, CreadoEn: c.CreadoEn.Time, Origen: ptrOrigen(c.Origen),
			Pedidos: c.Pedidos, UltimoPedidoEn: ptrFecha(c.UltimoPedidoEn), TieneCuenta: c.TieneCuenta,
			Sucursales: c.Sucursales, FormaPago: "contado", Bloqueado: c.Bloqueado,
			FiscalCompleto: len(faltantesFiscales(c.TipoPersona, c.TipoDocumento, c.Nit, c.MunicipioCodigo, c.EmailFacturacion, c.Email)) == 0,
		}
		if c.Credito {
			res[i].FormaPago = "credito"
		}
		if c.PlazoDias > 0 {
			res[i].PlazoDias = &c.PlazoDias
		}
	}
	return res, total, nil
}

type PedidoDeCliente struct {
	ID          int64           `json:"id"` // subpedido
	PedidoID    int64           `json:"pedido_id"`
	Estado      db.EstadoPedido `json:"estado"`
	CreadoEn    time.Time       `json:"creado_en"`
	Proveedor   string          `json:"proveedor"`
	Sucursal    string          `json:"sucursal"`
	Productos   int64           `json:"productos"`
	TotalSinIva int64           `json:"total_sin_iva"`
}

type Detalle struct {
	ID            int64             `json:"id"`
	RazonSocial   string            `json:"razon_social"`
	NIT           *string           `json:"nit"`
	Ciudad        string            `json:"ciudad"`
	Direccion     string            `json:"direccion"`
	Telefono      string            `json:"telefono"`
	Email         *string           `json:"email"`
	Estado        db.EstadoCliente  `json:"estado"`
	CreadoEn      time.Time         `json:"creado_en"`
	AceptaDatosEn *time.Time        `json:"acepta_datos_en"`
	Origen        *db.OrigenCliente `json:"origen"`
	VinculadoEn   *time.Time        `json:"vinculado_en"`
	TieneCuenta   bool              `json:"tiene_cuenta"`
	Sucursales    []string          `json:"sucursales"`
	Pedidos       []PedidoDeCliente `json:"pedidos"`
	Fiscal        Fiscal            `json:"fiscal"`
	// Por cada sucursal visible donde es cliente.
	Condiciones []Condicion `json:"condiciones"`
	// Enlace de invitación a la tienda sin usar (solo si no tiene cuenta).
	Invitacion *InvitacionVigente `json:"invitacion"`
}

// Obtener responde "no encontrado" si la ferretería no es cliente de la
// distribuidora de la sesión: no se revela que existe.
func (s *Service) Obtener(ctx context.Context, actor auth.Sesion, id int64) (Detalle, error) {
	prov, err := alcance(actor)
	if err != nil {
		return Detalle{}, err
	}
	// Visible si es cliente de alguna de las sucursales del usuario.
	sucursales, err := actor.SucursalesVisibles(nil)
	if err != nil {
		return Detalle{}, err
	}
	c, err := s.q.ObtenerClientePanel(ctx, db.ObtenerClientePanelParams{ID: id, ProveedorID: prov, SucursalIds: sucursales})
	if database.NoEncontrado(err) {
		return Detalle{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return Detalle{}, err
	}
	pedidos, err := s.q.SubpedidosDeCliente(ctx, db.SubpedidosDeClienteParams{ClienteID: id, ProveedorID: prov, SucursalIds: sucursales})
	if err != nil {
		return Detalle{}, err
	}
	d := Detalle{
		ID: c.ID, RazonSocial: c.RazonSocial, NIT: ptrTexto(c.Nit), Ciudad: c.Ciudad, Direccion: c.Direccion,
		Telefono: c.Telefono, Email: ptrTexto(c.Email), Estado: c.Estado, CreadoEn: c.CreadoEn.Time,
		AceptaDatosEn: ptrFecha(c.AceptaDatosEn), Origen: ptrOrigen(c.Origen), VinculadoEn: ptrFecha(c.VinculadoEn),
		TieneCuenta: c.TieneCuenta, Sucursales: c.Sucursales, Pedidos: make([]PedidoDeCliente, len(pedidos)),
	}
	for i, p := range pedidos {
		d.Pedidos[i] = PedidoDeCliente{
			ID: p.ID, PedidoID: p.PedidoID, Estado: p.Estado, CreadoEn: p.CreadoEn.Time,
			Proveedor: p.ProveedorNombre, Sucursal: p.SucursalNombre, Productos: p.Productos, TotalSinIva: p.TotalSinIva,
		}
	}
	if d.Fiscal, err = s.fiscal(ctx, s.q, id); err != nil {
		return Detalle{}, err
	}
	if d.Condiciones, err = s.condiciones(ctx, prov, sucursales, id); err != nil {
		return Detalle{}, err
	}
	if !d.TieneCuenta {
		if d.Invitacion, err = s.invitacionVigente(ctx, id); err != nil {
			return Detalle{}, err
		}
	}
	return d, nil
}

type Datos struct {
	RazonSocial string
	NIT         string
	Ciudad      string
	Direccion   string
	Telefono    string
	Email       string
}

// limpiar valida y normaliza los datos de una ferretería.
func (s *Service) limpiar(d Datos) (Datos, error) {
	var err error
	campos := []struct {
		nombre      string
		valor       *string
		maximo      int
		obligatorio bool
	}{
		{"razon_social", &d.RazonSocial, maxRazonSocial, true},
		{"nit", &d.NIT, maxNIT, false},
		{"ciudad", &d.Ciudad, maxCiudad, true},
		{"direccion", &d.Direccion, maxDireccion, true},
		{"telefono", &d.Telefono, 30, true},
		{"email", &d.Email, maxEmail, false},
	}
	for _, c := range campos {
		if *c.valor, err = validacion.Texto(c.nombre, *c.valor, c.maximo, c.obligatorio); err != nil {
			return d, err
		}
	}
	if d.Telefono, err = s.auth.NormalizarTelefono(d.Telefono); err != nil {
		return d, validacion.Nuevo("telefono", "Número de teléfono inválido")
	}
	if d.Email != "" && !strings.Contains(d.Email, "@") {
		return d, validacion.Nuevo("email", "Email inválido")
	}
	d.Email = strings.ToLower(d.Email)
	return d, nil
}

// Cuenta de acceso opcional para la ferretería que se registra a mano.
type Cuenta struct {
	Nombre           string
	Email            string
	Celular          string
	PasswordTemporal string
}

type Nuevo struct {
	Datos
	// La distribuidora declara que la ferretería la autorizó (Ley 1581).
	Autorizado bool
	Cuenta     *Cuenta
	// Sucursal en cuyo "Mis clientes" queda. Sin ella, la principal.
	SucursalID *int64
}

type Resultado struct {
	Cliente Detalle `json:"cliente"`
	// true: ya existía una ferretería con ese NIT o teléfono y se vinculó.
	Vinculado bool `json:"vinculado"`
}

// Crear registra a mano una ferretería en "Mis clientes" de la distribuidora.
// Si ya existe (mismo NIT o mismo teléfono del negocio), se vincula la
// existente en lugar de duplicarla, y no se crea otra cuenta.
func (s *Service) Crear(ctx context.Context, actor auth.Sesion, in Nuevo, m auth.Meta) (Resultado, error) {
	if actor.ProveedorID == nil {
		return Resultado{}, validacion.Nuevo("proveedor", "Solo una distribuidora registra sus propios clientes")
	}
	proveedorID := *actor.ProveedorID
	sucursalID, err := sucursales.Resolver(ctx, s.q, actor, in.SucursalID)
	if err != nil {
		return Resultado{}, err
	}
	if !in.Autorizado {
		return Resultado{}, validacion.Nuevo("autorizado", "Confirma que la ferretería te autorizó a registrar sus datos")
	}
	d, err := s.limpiar(in.Datos)
	if err != nil {
		return Resultado{}, err
	}
	if in.Cuenta != nil {
		if err := auth.ValidarPassword(in.Cuenta.PasswordTemporal); err != nil {
			return Resultado{}, validacion.Nuevo("cuenta_password", err.Error())
		}
	}

	var clienteID int64
	vinculado := false
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		existente, err := q.BuscarClienteExistente(ctx, db.BuscarClienteExistenteParams{Nit: texto(d.NIT), Telefono: d.Telefono})
		switch {
		case err == nil:
			clienteID, vinculado = existente, true
		case database.NoEncontrado(err):
			clienteID, err = q.CrearCliente(ctx, db.CrearClienteParams{
				RazonSocial: d.RazonSocial, Nit: texto(d.NIT), Ciudad: d.Ciudad, Direccion: d.Direccion,
				Telefono: d.Telefono, Email: texto(d.Email),
				// Sin fecha: la ferretería acepta el tratamiento de datos cuando ingrese ella misma.
			})
			if err != nil {
				return auth.ErrorDeGuardado(err)
			}
		default:
			return err
		}

		if err := q.VincularClienteProveedor(ctx, db.VincularClienteProveedorParams{
			ProveedorID: proveedorID, SucursalID: sucursalID, ClienteID: clienteID, Origen: db.OrigenClienteManual,
			CreadoPor: pgtype.Int8{Int64: actor.UsuarioID, Valid: true},
		}); err != nil {
			return err
		}

		if in.Cuenta != nil && !vinculado {
			usuarioID, err := s.auth.CrearUsuarioCon(ctx, q, auth.NuevoUsuario{
				Nombre: in.Cuenta.Nombre, Email: in.Cuenta.Email, Telefono: in.Cuenta.Celular,
				Password: in.Cuenta.PasswordTemporal, Rol: db.RolUsuarioCliente, ClienteID: &clienteID,
			}, &actor.UsuarioID, m)
			if err != nil {
				return deCuenta(err)
			}
			// Contraseña temporal: la ferretería pone la suya al ingresar.
			if err := q.ExigirCambioPassword(ctx, usuarioID); err != nil {
				return err
			}
		}

		accion := auditoria.ClienteCreado
		if vinculado {
			accion = auditoria.ClienteVinculado
		}
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &actor.UsuarioID, ProveedorID: &proveedorID, Accion: accion,
			Entidad: "cliente", EntidadID: &clienteID, IP: m.IP, UserAgent: m.UserAgent,
			Datos: map[string]any{"con_cuenta": in.Cuenta != nil && !vinculado},
		})
		return nil
	})
	if err != nil {
		return Resultado{}, err
	}
	c, err := s.Obtener(ctx, actor, clienteID)
	return Resultado{Cliente: c, Vinculado: vinculado}, err
}

// deCuenta marca los errores de la cuenta de acceso con el prefijo "cuenta_"
// para que el formulario los muestre en la sección correcta.
func deCuenta(err error) error {
	if v, ok := validacion.Como(err); ok {
		campo := v.Campo
		if campo == "telefono" {
			campo = "celular"
		}
		return validacion.Nuevo("cuenta_"+campo, v.Mensaje)
	}
	return err
}

// Editar: los datos de una ferretería los comparten todas las distribuidoras,
// así que en el piloto solo los cambia el superadmin.
func (s *Service) Editar(ctx context.Context, actor auth.Sesion, id int64, in Datos, m auth.Meta) (Detalle, error) {
	if actor.Rol != db.RolUsuarioSuperadmin {
		return Detalle{}, auth.ErrNoEncontrado
	}
	if _, err := s.Obtener(ctx, actor, id); err != nil {
		return Detalle{}, err
	}
	d, err := s.limpiar(in)
	if err != nil {
		return Detalle{}, err
	}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		if err := q.ActualizarCliente(ctx, db.ActualizarClienteParams{
			ID: id, RazonSocial: d.RazonSocial, Nit: texto(d.NIT), Ciudad: d.Ciudad, Direccion: d.Direccion,
			Telefono: d.Telefono, Email: texto(d.Email),
		}); err != nil {
			return auth.ErrorDeGuardado(err)
		}
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &actor.UsuarioID, Accion: auditoria.ClienteEditado,
			Entidad: "cliente", EntidadID: &id, IP: m.IP, UserAgent: m.UserAgent,
		})
		return nil
	})
	if err != nil {
		return Detalle{}, err
	}
	return s.Obtener(ctx, actor, id)
}

func texto(s string) pgtype.Text {
	return pgtype.Text{String: s, Valid: s != ""}
}

func ptrTexto(v pgtype.Text) *string {
	if !v.Valid {
		return nil
	}
	return &v.String
}

func ptrFecha(v pgtype.Timestamptz) *time.Time {
	if !v.Valid {
		return nil
	}
	return &v.Time
}

// ptrOrigen: "" = sin vínculo (el superadmin ve todos los clientes).
func ptrOrigen(v string) *db.OrigenCliente {
	if v == "" {
		return nil
	}
	o := db.OrigenCliente(v)
	return &o
}
