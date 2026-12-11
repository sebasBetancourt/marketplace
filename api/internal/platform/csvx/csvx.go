// Package csvx lee CSV de importación (productos, inventario): hasta 2 MB,
// UTF-8, BOM, coma o punto y coma.
package csvx

import (
	"bytes"
	"encoding/csv"
	"io"
	"strings"
	"unicode/utf8"

	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

const MaxBytes = 2 << 20

type Tabla struct {
	Idx   map[string]int
	Filas [][]string // sin encabezado; la fila del archivo es i+2
}

func Leer(r io.Reader, maxFilas int) (*Tabla, error) {
	datos, err := io.ReadAll(io.LimitReader(r, MaxBytes+1))
	if err != nil {
		return nil, err
	}
	if len(datos) > MaxBytes {
		return nil, validacion.Nuevo("csv", "El archivo pesa más de 2 MB")
	}
	datos = bytes.TrimPrefix(datos, []byte{0xef, 0xbb, 0xbf})
	if !utf8.Valid(datos) {
		return nil, validacion.Nuevo("csv", "El archivo debe estar en UTF-8")
	}
	sep := ','
	primera := string(datos)
	if i := strings.IndexAny(primera, "\r\n"); i >= 0 {
		primera = primera[:i]
	}
	if strings.Count(primera, ";") > strings.Count(primera, ",") {
		sep = ';'
	}
	cr := csv.NewReader(bytes.NewReader(datos))
	cr.Comma = sep
	cr.FieldsPerRecord = -1
	cr.TrimLeadingSpace = true
	recs, err := cr.ReadAll()
	if err != nil {
		return nil, validacion.Nuevo("csv", "No pude leer el CSV. Revisa comillas y columnas.")
	}
	if len(recs) < 2 {
		return nil, validacion.Nuevo("csv", "El CSV no tiene filas")
	}
	idx := map[string]int{}
	for i, h := range recs[0] {
		idx[strings.ToLower(strings.TrimSpace(h))] = i
	}
	if len(recs)-1 > maxFilas {
		return nil, validacion.Nuevo("csv", "El CSV tiene demasiadas filas. Pártelo en varios archivos.")
	}
	return &Tabla{Idx: idx, Filas: recs[1:]}, nil
}

func (t *Tabla) Campo(rec []string, nombre string) string {
	i, ok := t.Idx[nombre]
	if !ok || i >= len(rec) {
		return ""
	}
	return strings.TrimSpace(rec[i])
}

func (t *Tabla) Tiene(nombre string) bool {
	_, ok := t.Idx[nombre]
	return ok
}
