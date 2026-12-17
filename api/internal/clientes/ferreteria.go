package clientes

// "Mi ferretería" en la tienda (docs/plan-fase2-clientes.md, paso 6): la
// ferretería ve y corrige sus datos de facturación (D2), marca su ubicación con
// el GPS del celular (D6) y ve qué sucursales la tienen bloqueada, con el
// motivo y el WhatsApp (D5). Nunca ve plazos, cupos ni quién la bloqueó.
//
// La ferretería sale SIEMPRE de la sesión.

import (
	"context"

	"github.com/jackc/pgx/v5/pgtype"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/catalogo"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/documento"
)

type MiFerreteria struct {
	Fiscal   Fiscal             `json:"fiscal"`
	Bloqueos []catalogo.Bloqueo `json:"bloqueos"`
}

func clienteDe(actor auth.Sesion) (int64, error) {
	if actor.ClienteID == nil {
		return 0, auth.ErrNoEncontrado
	}
	return *actor.ClienteID, nil
}

func (s *Service) MiFerreteria(ctx context.Context, actor auth.Sesion) (MiFerreteria, error) {
	id, err := clienteDe(actor)
	if err != nil {
		return MiFerreteria{}, err
	}
	f, err := s.fiscal(ctx, s.q, id)
	if err != nil {
		return MiFerreteria{}, err
	}
	filas, err := s.q.BloqueosDeCliente(ctx, id)
	if err != nil {
		return MiFerreteria{}, err
	}
	res := MiFerreteria{Fiscal: f, Bloqueos: make([]catalogo.Bloqueo, len(filas))}
	for i, b := range filas {
		res.Bloqueos[i] = catalogo.NuevoBloqueo(b.Slug, b.Nombre, b.Whatsapp, b.MotivoBloqueo)
	}
	return res, nil
}

// EditarMiFiscal: la ferretería completa o corrige sus datos de facturación,
// con las mismas validaciones que el panel. La ubicación va aparte (GPS).
func (s *Service) EditarMiFiscal(ctx context.Context, actor auth.Sesion, in DatosFiscales, m auth.Meta) (MiFerreteria, error) {
	id, err := clienteDe(actor)
	if err != nil {
		return MiFerreteria{}, err
	}
	in.Ubicacion = nil
	if err := s.guardarFiscal(ctx, actor, id, in, m); err != nil {
		return MiFerreteria{}, err
	}
	return s.MiFerreteria(ctx, actor)
}

// GuardarUbicacion: la ubicación del local desde el GPS del celular.
func (s *Service) GuardarUbicacion(ctx context.Context, actor auth.Sesion, lat, lng float64, m auth.Meta) (MiFerreteria, error) {
	id, err := clienteDe(actor)
	if err != nil {
		return MiFerreteria{}, err
	}
	u, err := documento.NuevaUbicacion(lat, lng)
	if err != nil {
		return MiFerreteria{}, err
	}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		antes, err := s.fiscal(ctx, q, id)
		if err != nil {
			return err
		}
		if err := q.ActualizarUbicacionCliente(ctx, db.ActualizarUbicacionClienteParams{
			ID: id, Latitud: u.Latitud, Longitud: u.Longitud, UsuarioID: pgtype.Int8{Int64: actor.UsuarioID, Valid: true},
		}); err != nil {
			return err
		}
		var anterior any
		if antes.Ubicacion != nil {
			anterior = []float64{antes.Ubicacion.Latitud, antes.Ubicacion.Longitud}
		}
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &actor.UsuarioID, Accion: auditoria.ClienteFiscal, Entidad: "cliente", EntidadID: &id,
			IP: m.IP, UserAgent: m.UserAgent,
			Datos: map[string]any{"ubicacion": map[string]any{"antes": anterior, "ahora": []float64{u.Latitud, u.Longitud}}},
		})
		return nil
	})
	if err != nil {
		return MiFerreteria{}, err
	}
	return s.MiFerreteria(ctx, actor)
}
