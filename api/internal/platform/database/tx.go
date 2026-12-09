package database

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sebasBetancourt/marketplace/api/internal/db"
)

// EnTx corre fn dentro de una transacción. Si fn devuelve error (o hace
// panic), se hace rollback; si no, commit.
func EnTx(ctx context.Context, pool *pgxpool.Pool, fn func(q *db.Queries) error) error {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck // después del commit no hace nada

	if err := fn(db.New(tx)); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// Códigos de error de Postgres que la aplicación traduce a respuestas claras.
const (
	codigoUnico       = "23505"
	codigoForanea     = "23503"
	codigoRestriccion = "23514"
)

// ViolacionUnica devuelve el nombre de la restricción si err es un duplicado.
func ViolacionUnica(err error) (restriccion string, ok bool) {
	return codigo(err, codigoUnico)
}

// ViolacionForanea devuelve la restricción si err referencia una fila que no existe.
func ViolacionForanea(err error) (restriccion string, ok bool) {
	return codigo(err, codigoForanea)
}

// ViolacionCheck devuelve la restricción CHECK que falló.
func ViolacionCheck(err error) (restriccion string, ok bool) {
	return codigo(err, codigoRestriccion)
}

func codigo(err error, c string) (string, bool) {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == c {
		return pgErr.ConstraintName, true
	}
	return "", false
}

// NoEncontrado indica si una consulta :one no devolvió filas.
func NoEncontrado(err error) bool {
	return errors.Is(err, pgx.ErrNoRows)
}
