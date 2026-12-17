package clientes

// Invitaciones a la tienda (docs/plan-fase2-clientes.md, D10): la distribuidora
// genera un enlace de un solo uso para que una ferretería sin cuenta (registrada
// a mano o importada) cree la suya ligada a su ficha. El panel arma el enlace
// con la URL de la tienda y lo manda por WhatsApp.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

// InvitacionVigente: la que está sin usar y sin vencer (el token no se puede
// volver a mostrar: solo se guarda su hash).
type InvitacionVigente struct {
	CreadoEn  time.Time `json:"creado_en"`
	VenceEn   time.Time `json:"vence_en"`
	Proveedor string    `json:"proveedor"`
}

type InvitacionNueva struct {
	// Se muestra una sola vez: con él, el panel arma /registro?invitacion=….
	Token   string    `json:"token"`
	VenceEn time.Time `json:"vence_en"`
}

func (s *Service) invitacionVigente(ctx context.Context, clienteID int64) (*InvitacionVigente, error) {
	i, err := s.q.InvitacionVigente(ctx, clienteID)
	if database.NoEncontrado(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &InvitacionVigente{CreadoEn: i.CreadoEn.Time, VenceEn: i.VenceEn.Time, Proveedor: i.ProveedorNombre}, nil
}

// Invitar genera un enlace nuevo (anula el anterior). Solo una cuenta que tenga
// a la ferretería como cliente, y solo si la ferretería aún no tiene cuenta.
func (s *Service) Invitar(ctx context.Context, actor auth.Sesion, id int64, m auth.Meta) (InvitacionNueva, error) {
	if actor.ProveedorID == nil {
		return InvitacionNueva{}, validacion.Nuevo("cliente", "Las invitaciones las envía cada distribuidora a sus clientes")
	}
	c, err := s.Obtener(ctx, actor, id)
	if err != nil {
		return InvitacionNueva{}, err
	}
	if c.TieneCuenta {
		return InvitacionNueva{}, validacion.Nuevo("cliente", "Esta ferretería ya tiene cuenta en la tienda")
	}
	token, hash, err := auth.NuevaInvitacion()
	if err != nil {
		return InvitacionNueva{}, err
	}
	vence := time.Now().Add(auth.VigenciaInvitacion)
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		if err := q.AnularInvitacionesCliente(ctx, id); err != nil {
			return err
		}
		invID, err := q.CrearInvitacion(ctx, db.CrearInvitacionParams{
			ClienteID: id, ProveedorID: *actor.ProveedorID, CreadoPor: actor.UsuarioID,
			TokenHash: hash, VenceEn: pgtype.Timestamptz{Time: vence, Valid: true},
		})
		if err != nil {
			return err
		}
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &actor.UsuarioID, ProveedorID: actor.ProveedorID, Accion: auditoria.ClienteInvitado,
			Entidad: "cliente", EntidadID: &id, IP: m.IP, UserAgent: m.UserAgent,
			Datos: map[string]any{"invitacion": invID},
		})
		return nil
	})
	if err != nil {
		return InvitacionNueva{}, err
	}
	return InvitacionNueva{Token: token, VenceEn: vence}, nil
}
