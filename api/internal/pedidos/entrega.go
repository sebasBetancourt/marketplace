package pedidos

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

// Prueba de entrega (fase 10, D7; docs/plan-fase10-mora-entrega.md). La foto
// es un dato personal: vive en el almacenamiento privado y solo sale por la
// API con sesión (el panel con pedidos:ver; la ferretería, la de su pedido).

const notaEntregaMaxima = 500

var (
	ErrFotoObligatoria = validacion.Nuevo("foto", "Esta sucursal pide la foto de la entrega para marcarla como entregada")
	ErrSinReportada    = errors.New("no hay una entrega reportada pendiente")
	ErrSinFoto         = errors.New("la entrega no tiene foto")
)

// PruebaEntrega: lo que sube el panel al marcar entregado (la foto ya guardada).
type PruebaEntrega struct {
	Foto string // nombre en el almacenamiento privado; "" = sin foto
	Nota string
}

type EntregaPanel struct {
	ID          int64      `json:"id"`
	Estado      string     `json:"estado"` // reportada | confirmada
	Origen      string     `json:"origen"` // panel | enlace (el transportista)
	TieneFoto   bool       `json:"tiene_foto"`
	Nota        *string    `json:"nota"`
	CreadoEn    time.Time  `json:"creado_en"`
	CreadoPor   *string    `json:"creado_por"` // null = el transportista por el enlace
	ResueltoEn  *time.Time `json:"resuelto_en"`
	ResueltoPor *string    `json:"resuelto_por"`
}

func entregaDe(ctx context.Context, q *db.Queries, subID int64) (*EntregaPanel, error) {
	e, err := q.EntregaDeSubpedido(ctx, subID)
	if database.NoEncontrado(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	res := &EntregaPanel{
		ID: e.ID, Estado: e.Estado, Origen: e.Origen, TieneFoto: e.Foto.Valid, Nota: ptrTexto(e.Nota),
		CreadoEn: e.CreadoEn.Time, CreadoPor: ptrTexto(e.CreadoPor), ResueltoPor: ptrTexto(e.ResueltoPor),
	}
	if e.ResueltoEn.Valid {
		res.ResueltoEn = &e.ResueltoEn.Time
	}
	return res, nil
}

// registrarEntrega corre dentro de la transacción que marca entregado:
//   - con foto o nota del panel: queda confirmada (y una reportada pendiente se reemplaza);
//   - sin ellas, una reportada por el transportista se confirma;
//   - sin nada, solo pasa si la sucursal no exige la foto.
func (s *Service) registrarEntrega(ctx context.Context, q *db.Queries, actor auth.Sesion, sp db.SubpedidoParaCambioRow, prueba *PruebaEntrega, m auth.Meta) error {
	rep, err := q.EntregaReportada(ctx, sp.ID)
	hayReportada := err == nil
	if err != nil && !database.NoEncontrado(err) {
		return err
	}
	usuario := pgtype.Int8{Int64: actor.UsuarioID, Valid: true}
	prov := sp.ProveedorID
	if prueba != nil && (prueba.Foto != "" || prueba.Nota != "") {
		obligatoria, err := q.FotoEntregaObligatoria(ctx, sp.SucursalID)
		if err != nil {
			return err
		}
		if obligatoria && prueba.Foto == "" && !hayReportada {
			return ErrFotoObligatoria
		}
		if hayReportada {
			if _, err := q.RechazarEntrega(ctx, db.RechazarEntregaParams{
				SubpedidoID: sp.ID, UsuarioID: usuario, Motivo: pgtype.Text{String: "Reemplazada por la del panel", Valid: true},
			}); err != nil {
				return err
			}
		}
		id, err := q.CrearEntrega(ctx, db.CrearEntregaParams{
			ProveedorID: sp.ProveedorID, SucursalID: sp.SucursalID, SubpedidoID: sp.ID,
			Foto: pgtype.Text{String: prueba.Foto, Valid: prueba.Foto != ""}, Nota: pgtype.Text{String: prueba.Nota, Valid: prueba.Nota != ""},
			Origen: "panel", Estado: "confirmada", CreadoPor: usuario, ResueltoPor: usuario,
		})
		if err != nil {
			return err
		}
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &actor.UsuarioID, ProveedorID: &prov, Accion: auditoria.EntregaConfirmada, Entidad: "entrega", EntidadID: &id,
			IP: m.IP, UserAgent: m.UserAgent, Datos: map[string]any{"subpedido_id": sp.ID, "origen": "panel", "foto": prueba.Foto != ""},
		})
		return nil
	}
	if hayReportada {
		if err := q.ConfirmarEntrega(ctx, db.ConfirmarEntregaParams{ID: rep.ID, UsuarioID: usuario}); err != nil {
			return err
		}
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &actor.UsuarioID, ProveedorID: &prov, Accion: auditoria.EntregaConfirmada, Entidad: "entrega", EntidadID: &rep.ID,
			IP: m.IP, UserAgent: m.UserAgent, Datos: map[string]any{"subpedido_id": sp.ID, "origen": "enlace"},
		})
		return nil
	}
	obligatoria, err := q.FotoEntregaObligatoria(ctx, sp.SucursalID)
	if err != nil {
		return err
	}
	if obligatoria {
		return ErrFotoObligatoria
	}
	return nil
}

// Entregar marca entregado con la prueba del panel (foto y nota opcionales,
// según la sucursal) y los pagos de contado, como el cambio de estado normal.
func (s *Service) Entregar(ctx context.Context, actor auth.Sesion, id int64, prueba PruebaEntrega, venta VentaPedida, m auth.Meta) error {
	nota, err := validacion.Texto("nota", prueba.Nota, notaEntregaMaxima, false)
	if err != nil {
		return err
	}
	prueba.Nota = nota
	return s.cambiarEstado(ctx, actor, id, db.EstadoPedidoEntregado, "", venta, &prueba, m)
}

// RechazarReportada: la oficina no reconoce la entrega que reportó el
// transportista (foto de otro sitio, mercancía incompleta…). El pedido no cambia.
func (s *Service) RechazarReportada(ctx context.Context, actor auth.Sesion, id int64, motivo string, m auth.Meta) error {
	motivo, err := validacion.Texto("motivo", motivo, notaEntregaMaxima, true)
	if err != nil {
		return validacion.Nuevo("motivo", "Escribe por qué no se acepta la entrega reportada")
	}
	return database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		sp, err := bloquear(ctx, q, actor, id)
		if err != nil {
			return err
		}
		rep, err := q.EntregaReportada(ctx, sp.ID)
		if database.NoEncontrado(err) {
			return ErrSinReportada
		}
		if err != nil {
			return err
		}
		if _, err := q.RechazarEntrega(ctx, db.RechazarEntregaParams{
			SubpedidoID: sp.ID, UsuarioID: pgtype.Int8{Int64: actor.UsuarioID, Valid: true}, Motivo: pgtype.Text{String: motivo, Valid: true},
		}); err != nil {
			return err
		}
		prov := sp.ProveedorID
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &actor.UsuarioID, ProveedorID: &prov, Accion: auditoria.EntregaRechazada, Entidad: "entrega", EntidadID: &rep.ID,
			IP: m.IP, UserAgent: m.UserAgent, Datos: map[string]any{"subpedido_id": sp.ID, "motivo": motivo},
		})
		return nil
	})
}

// FotoEntrega (panel): el nombre del archivo de la entrega vigente del subpedido.
func (s *Service) FotoEntrega(ctx context.Context, actor auth.Sesion, id int64) (string, error) {
	var foto string
	err := database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		sp, err := bloquear(ctx, q, actor, id)
		if err != nil {
			return err
		}
		e, err := q.EntregaDeSubpedido(ctx, sp.ID)
		if database.NoEncontrado(err) || (err == nil && !e.Foto.Valid) {
			return ErrSinFoto
		}
		if err != nil {
			return err
		}
		foto = e.Foto.String
		return nil
	})
	return foto, err
}

// FotoEntregaMia (tienda): solo la confirmada de un subpedido de la ferretería.
func (s *Service) FotoEntregaMia(ctx context.Context, clienteID, subID int64) (string, error) {
	f, err := s.q.FotoEntregaDeCliente(ctx, db.FotoEntregaDeClienteParams{SubpedidoID: subID, ClienteID: clienteID})
	if database.NoEncontrado(err) {
		return "", auth.ErrNoEncontrado
	}
	if err != nil {
		return "", err
	}
	return f.String, nil
}
