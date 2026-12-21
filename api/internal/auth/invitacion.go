package auth

// Registro con enlace de invitación (docs/plan-fase2-clientes.md, D10): una
// ferretería que la distribuidora registró o importó crea su cuenta ligada a
// SU ficha, sin crear otra. El enlace sirve una vez, vence y se anula al
// generar otro. El token en claro nunca se guarda: solo su hash, como las
// sesiones.

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

// VigenciaInvitacion: cuánto dura un enlace de invitación.
const VigenciaInvitacion = 7 * 24 * time.Hour

var ErrInvitacionInvalida = errors.New("invitación inválida, usada, anulada o vencida")

// NuevaInvitacion devuelve el token para el enlace y su hash para guardar.
func NuevaInvitacion() (token string, hash []byte, err error) {
	return nuevoToken()
}

// NuevoToken / HashToken: para otros enlaces de un solo destino (guías de
// despacho). Solo se guarda el hash.
func NuevoToken() (token string, hash []byte, err error) { return nuevoToken() }

func HashToken(token string) []byte { return hashToken(token) }

type Invitacion struct {
	RazonSocial string `json:"razon_social"`
	Ciudad      string `json:"ciudad"`
}

// invitacionValida bloquea la invitación (FOR UPDATE) y revisa que se pueda usar.
func (s *Service) invitacionValida(ctx context.Context, q *db.Queries, token string) (db.InvitacionPorTokenRow, error) {
	token = strings.TrimSpace(token)
	if token == "" || len(token) > 100 {
		return db.InvitacionPorTokenRow{}, ErrInvitacionInvalida
	}
	inv, err := q.InvitacionPorToken(ctx, hashToken(token))
	if database.NoEncontrado(err) {
		return inv, ErrInvitacionInvalida
	}
	if err != nil {
		return inv, err
	}
	if inv.UsadaEn.Valid || inv.AnuladaEn.Valid || !inv.VenceEn.Time.After(s.ahora()) || inv.TieneCuenta {
		return inv, ErrInvitacionInvalida
	}
	return inv, nil
}

// VerInvitacion: la ferretería a la que corresponde el enlace, para mostrarla
// en el registro ("Vas a crear la cuenta de …").
func (s *Service) VerInvitacion(ctx context.Context, token string) (Invitacion, error) {
	var res Invitacion
	err := database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		inv, err := s.invitacionValida(ctx, q, token)
		if err != nil {
			return err
		}
		res = Invitacion{RazonSocial: inv.RazonSocial, Ciudad: inv.Ciudad}
		return nil
	})
	return res, err
}

type RegistroInvitacion struct {
	Token       string
	Nombre      string
	Email       string
	Celular     string
	Password    string
	AceptaDatos bool
}

// RegistrarConInvitacion crea la cuenta de la persona ligada a la ferretería de
// la invitación, registra la aceptación del tratamiento de datos, marca el
// enlace como usado y deja la sesión iniciada.
func (s *Service) RegistrarConInvitacion(ctx context.Context, in RegistroInvitacion, m Meta) (ResultadoLogin, error) {
	if err := s.limiteRegistros(ctx, m, auditoria.ClienteRegistrado); err != nil {
		return ResultadoLogin{}, err
	}
	if !in.AceptaDatos {
		return ResultadoLogin{}, validacion.Nuevo("acepta_datos", "Debes autorizar el tratamiento de tus datos para registrarte")
	}
	var usuarioID int64
	err := database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		inv, err := s.invitacionValida(ctx, q, in.Token)
		if err != nil {
			return err
		}
		clienteID := inv.ClienteID
		usuarioID, err = s.CrearUsuarioCon(ctx, q, NuevoUsuario{
			Nombre: in.Nombre, Email: in.Email, Telefono: in.Celular, Password: in.Password,
			Rol: db.RolUsuarioCliente, ClienteID: &clienteID,
		}, nil, m)
		if err != nil {
			return err
		}
		if err := q.UsarInvitacion(ctx, db.UsarInvitacionParams{ID: inv.ID, UsuarioID: pgInt8(&usuarioID)}); err != nil {
			return err
		}
		if err := q.AceptarDatosCliente(ctx, clienteID); err != nil {
			return err
		}
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &usuarioID, Accion: auditoria.ClienteRegistrado,
			Entidad: "cliente", EntidadID: &clienteID, IP: m.IP, UserAgent: m.UserAgent,
			Datos: map[string]any{"invitacion": inv.ID},
		})
		return nil
	})
	if err != nil {
		return ResultadoLogin{}, err
	}
	u, err := s.q.ObtenerUsuario(ctx, usuarioID)
	if err != nil {
		return ResultadoLogin{}, err
	}
	return s.completarLogin(ctx, u, db.CanalSesionTienda, "", m, false)
}
