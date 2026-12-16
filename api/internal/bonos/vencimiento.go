package bonos

import (
	"context"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
)

const (
	loteVencimiento      = 500
	intervaloVencimiento = time.Hour
)

// VencerLote deja en 0 un lote vencido y lo registra en el historial. Si el
// lote no está vencido o ya no tiene saldo, no hace nada.
func VencerLote(ctx context.Context, q *db.Queries, id int64) error {
	v, err := q.VencerLote(ctx, id)
	if database.NoEncontrado(err) {
		return nil
	}
	if err != nil {
		return err
	}
	return q.RegistrarMovimientoBilletera(ctx, db.RegistrarMovimientoBilleteraParams{
		ProveedorID: v.ProveedorID, SucursalID: v.SucursalID, ClienteID: v.ClienteID, Tipo: db.TipoMovimientoBilleteraVencimiento,
		Monto: -v.Vencido, BonoID: pgtype.Int8{Int64: id, Valid: true}, Nota: texto("El bono venció"),
	})
}

// VencerPendientes registra todos los lotes vencidos con saldo, por tandas.
// El saldo disponible ya los excluye por fecha; esto deja el historial y los
// lotes cuadrados. Es idempotente: se puede correr las veces que sea.
func VencerPendientes(ctx context.Context, pool *pgxpool.Pool) (lotes int, err error) {
	for {
		n := 0
		err = database.EnTx(ctx, pool, func(q *db.Queries) error {
			ids, err := q.LotesPorVencer(ctx, loteVencimiento)
			if err != nil {
				return err
			}
			for _, id := range ids {
				if err := VencerLote(ctx, q, id); err != nil {
					return err
				}
			}
			n = len(ids)
			return nil
		})
		if err != nil {
			return lotes, err
		}
		lotes += n
		if n < loteVencimiento {
			return lotes, nil
		}
	}
}

// IniciarVencimiento corre VencerPendientes al arrancar y cada hora, hasta
// que ctx se cancele. Cuando River esté montado, pasa a ser un trabajo periódico.
func IniciarVencimiento(ctx context.Context, pool *pgxpool.Pool, logger *slog.Logger) {
	correr := func() {
		n, err := VencerPendientes(ctx, pool)
		switch {
		case err != nil && ctx.Err() == nil:
			logger.Error("vencimiento de bonos", "err", err)
		case n > 0:
			logger.Info("bonos vencidos registrados", "lotes", n)
		}
	}
	go func() {
		correr()
		t := time.NewTicker(intervaloVencimiento)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				correr()
			}
		}
	}()
}
