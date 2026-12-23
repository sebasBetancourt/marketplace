// Package auditoria registra lo que pasa en la plataforma: accesos, cambios de
// seguridad y, más adelante, acciones de negocio (bloqueos, cambios de estado).
// La tabla es de solo inserción: un trigger impide editar o borrar registros.
package auditoria

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/netip"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/sebasBetancourt/marketplace/api/internal/db"
)

// Acciones de auth. Las de otros módulos se agregan aquí mismo para tener la
// lista completa en un solo lugar.
const (
	Login                 = "login"
	LoginFallido          = "login_fallido"
	LoginBloqueado        = "login_bloqueado"
	Login2FAFallido       = "login_2fa_fallido"
	Logout                = "logout"
	SesionRevocada        = "sesion_revocada"
	SesionesRevocadas     = "sesiones_revocadas"
	TOTPActivado          = "2fa_activado"
	TOTPDesactivado       = "2fa_desactivado"
	UsuarioCreado         = "usuario_creado"
	PasswordCambiado      = "password_cambiado"
	PasswordFallido       = "password_fallido"
	PasswordReseteado     = "password_reseteado"
	ClienteRegistrado     = "cliente_registrado"
	ProveedorRegistrado   = "proveedor_registrado"
	ProductoCreado        = "producto_creado"
	ProductoEditado       = "producto_editado"
	ProductoBloqueado     = "producto_bloqueado"
	ProductoDesbloqueado  = "producto_desbloqueado"
	CategoriaCreada       = "categoria_creada"
	CategoriaEditada      = "categoria_editada"
	UsuarioEditado        = "usuario_editado"
	UsuarioRol            = "usuario_rol_cambiado"
	UsuarioActivado       = "usuario_activado"
	UsuarioPermisos       = "usuario_permisos"
	PerfilCreado          = "perfil_creado"
	PerfilEditado         = "perfil_editado"
	UsuarioDesactivado    = "usuario_desactivado"
	PedidoCreado          = "pedido_creado"
	PedidoEstado          = "pedido_estado_cambiado"
	PedidoPrecios         = "pedido_precios_editados"
	PedidoCancelado       = "pedido_cancelado"
	ClienteCreado         = "cliente_creado"
	ClienteVinculado      = "cliente_vinculado"
	ClienteEditado        = "cliente_editado"
	ClienteFiscal         = "cliente_fiscal_editado"
	ClienteCondiciones    = "cliente_condiciones"
	ClienteBloqueado      = "cliente_bloqueado"
	ClienteDesbloqueado   = "cliente_desbloqueado"
	ClienteInvitado       = "cliente_invitado"
	ClientesImportados    = "clientes_importados"
	CuentaCreada          = "cuenta_creada"
	CuentaAnulada         = "cuenta_anulada"
	ReciboCreado          = "recibo_creado"
	ReciboAnulado         = "recibo_anulado"
	SaldoFavorAplicado    = "saldo_favor_aplicado"
	SaldoFavorDevuelto    = "saldo_favor_devuelto"
	CuentaBancaria        = "cuenta_bancaria_guardada"
	CarteraImportada      = "cartera_importada"
	GuiaCreada            = "guia_creada"
	GuiaAnulada           = "guia_anulada"
	GuiaCompartida        = "guia_compartida"
	TurnoAbierto          = "turno_abierto"
	TurnoCerrado          = "turno_cerrado"
	EgresoCreado          = "egreso_creado"
	EgresoAnulado         = "egreso_anulado"
	IngresoCreado         = "ingreso_creado"
	IngresoAnulado        = "ingreso_anulado"
	TrasladoCaja          = "traslado_caja"
	SaldoInicialCuenta    = "saldo_inicial_cuenta"
	CobroPedido           = "cobro_pedido"
	VentaMostrador        = "venta_mostrador"
	VentaMostradorAnulada = "venta_mostrador_anulada"
	DevolucionMostrador   = "devolucion_mostrador"
	ConexionFactus        = "conexion_factus"
	FacturacionSucursal   = "facturacion_sucursal"
	DocumentoEmitido      = "documento_emitido"
	DocumentoValidado     = "documento_validado"
	DocumentoRechazado    = "documento_rechazado"
	DocumentoDescartado   = "documento_descartado"
	TerceroCreado         = "tercero_creado"
	TerceroEditado        = "tercero_editado"
	CompraRegistrada      = "compra_registrada"
	CompraAnulada         = "compra_anulada"
	VendedorGuardado      = "vendedor_guardado"
	VendedorAsignado      = "vendedor_asignado"
	InformeExportado      = "informe_exportado"
	MoraSucursal          = "mora_sucursal"
	TasaMoraCliente       = "tasa_mora_cliente"
	UsuraRegistrada       = "usura_registrada"
	InteresAprobado       = "interes_aprobado"
	InteresDescartado     = "interes_descartado"
	BonoPerdidoMora       = "bono_perdido_mora"
	EntregaReportada      = "entrega_reportada"
	EntregaConfirmada     = "entrega_confirmada"
	EntregaRechazada      = "entrega_rechazada"
	ProveedorEditado      = "proveedor_editado"
	SucursalCreada        = "sucursal_creada"
	SucursalEditada       = "sucursal_editada"
	SucursalActivada      = "sucursal_activada"
	SucursalDesactivada   = "sucursal_desactivada"
	ProveedorSuspendido   = "proveedor_suspendido"
	ProveedorReactivado   = "proveedor_reactivado"
	StockMovimiento       = "stock_movimiento"
	ReglaBonoCreada       = "regla_bono_creada"
	ReglaBonoEditada      = "regla_bono_editada"
	BilleteraAjuste       = "billetera_ajuste"
)

type Evento struct {
	UsuarioID     *int64
	ProveedorID   *int64
	Accion        string
	Entidad       string
	EntidadID     *int64
	Identificador string
	IP            *netip.Addr
	UserAgent     string
	Datos         map[string]any
}

type Registrador struct {
	q      *db.Queries
	logger *slog.Logger
}

func NuevoRegistrador(q *db.Queries, logger *slog.Logger) *Registrador {
	return &Registrador{q: q, logger: logger}
}

// Registrar guarda el evento. Si falla, lo deja en el log en lugar de romper
// la operación del usuario: perder un registro es malo, pero bloquear un login
// porque la auditoría falló sería peor.
func (r *Registrador) Registrar(ctx context.Context, e Evento) {
	r.RegistrarCon(ctx, r.q, e)
}

// RegistrarCon usa otras queries, por ejemplo las de una transacción en curso,
// para que el evento y el cambio que lo origina se guarden juntos.
func (r *Registrador) RegistrarCon(ctx context.Context, q *db.Queries, e Evento) {
	datos := []byte("{}")
	if len(e.Datos) > 0 {
		if b, err := json.Marshal(e.Datos); err == nil {
			datos = b
		}
	}

	err := q.RegistrarAuditoria(ctx, db.RegistrarAuditoriaParams{
		UsuarioID:     pgInt8(e.UsuarioID),
		ProveedorID:   pgInt8(e.ProveedorID),
		Accion:        e.Accion,
		Entidad:       texto(e.Entidad),
		EntidadID:     pgInt8(e.EntidadID),
		Identificador: texto(e.Identificador),
		Ip:            e.IP,
		UserAgent:     texto(e.UserAgent),
		Datos:         datos,
	})
	if err != nil {
		r.logger.Error("auditoría: no se pudo registrar", "accion", e.Accion, "error", err)
	}
}

func pgInt8(v *int64) pgtype.Int8 {
	if v == nil {
		return pgtype.Int8{}
	}
	return pgtype.Int8{Int64: *v, Valid: true}
}

func texto(s string) pgtype.Text {
	return pgtype.Text{String: s, Valid: s != ""}
}
