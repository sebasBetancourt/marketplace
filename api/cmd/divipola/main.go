// Command divipola genera la migración de datos de municipios (DIVIPOLA del
// DANE) a partir del CSV oficial de datos.gov.co ("DIVIPOLA - Códigos
// municipios", gdxc-w37w; https://www.datos.gov.co/resource/gdxc-w37w.csv?$limit=5000).
//
//	go run ./cmd/divipola -csv divipola.csv > db/migrations/00011_municipios.sql
//
// Reconoce los encabezados por su contenido (con o sin tildes, en cualquier
// orden): código y nombre del departamento, y código y nombre del municipio.
// Si el código del municipio viene con 5 dígitos, se usa tal cual; si viene
// sin los del departamento, se completa.
package main

import (
	"encoding/csv"
	"flag"
	"fmt"
	"io"
	"os"
	"slices"
	"strings"
	"unicode"

	"golang.org/x/text/runes"
	"golang.org/x/text/transform"
	"golang.org/x/text/unicode/norm"
)

type municipio struct {
	codigo, nombre, depCodigo, departamento string
}

func main() {
	ruta := flag.String("csv", "", "CSV de la DIVIPOLA (datos.gov.co, gdxc-w37w)")
	flag.Parse()
	if *ruta == "" {
		fmt.Fprintln(os.Stderr, "uso: go run ./cmd/divipola -csv divipola.csv > db/migrations/00011_municipios.sql")
		os.Exit(2)
	}
	f, err := os.Open(*ruta)
	if err != nil {
		fallar(err)
	}
	defer f.Close()
	ms, err := leer(f)
	if err != nil {
		fallar(err)
	}
	escribir(os.Stdout, ms)
	fmt.Fprintf(os.Stderr, "%d municipios\n", len(ms))
}

func fallar(err error) {
	fmt.Fprintln(os.Stderr, "divipola:", err)
	os.Exit(1)
}

// clave: minúsculas, sin tildes ni signos, para reconocer encabezados.
func clave(s string) string {
	t := transform.Chain(norm.NFD, runes.Remove(runes.In(unicode.Mn)), norm.NFC)
	s, _, _ = transform.String(t, strings.ToLower(strings.TrimSpace(strings.TrimPrefix(s, "\ufeff"))))
	return strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			return r
		}
		return -1
	}, s)
}

func leer(r io.Reader) ([]municipio, error) {
	cr := csv.NewReader(r)
	cr.FieldsPerRecord = -1
	enc, err := cr.Read()
	if err != nil {
		return nil, err
	}
	col := map[string]int{"depCod": -1, "depNom": -1, "munCod": -1, "munNom": -1}
	for i, h := range enc {
		// Acepta los nombres largos ("Código DANE del departamento") y los
		// abreviados de datos.gov.co ("cod_dpto", "nom_mpio").
		k := clave(h)
		esCodigo := strings.Contains(k, "cod")
		esDep := strings.Contains(k, "dep") || strings.Contains(k, "dpto")
		esMun := strings.Contains(k, "mun") || strings.Contains(k, "mpio")
		switch {
		case esDep && esCodigo:
			col["depCod"] = i
		case esDep:
			col["depNom"] = i
		case esMun && esCodigo:
			col["munCod"] = i
		case esMun && strings.Contains(k, "nom"), k == "municipio":
			col["munNom"] = i
		}
	}
	for c, i := range col {
		if i < 0 {
			return nil, fmt.Errorf("no encontré la columna %s en el encabezado %q", c, enc)
		}
	}
	var res []municipio
	vistos := map[string]bool{}
	for n := 2; ; n++ {
		rec, err := cr.Read()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("fila %d: %w", n, err)
		}
		campo := func(c string) string { return strings.TrimSpace(rec[col[c]]) }
		dep := soloDigitos(campo("depCod"))
		mun := soloDigitos(campo("munCod"))
		if len(dep) == 1 {
			dep = "0" + dep
		}
		switch len(mun) {
		case 3:
			mun = dep + mun
		case 4:
			mun = "0" + mun
		}
		if len(dep) != 2 || len(mun) != 5 || !strings.HasPrefix(mun, dep) {
			return nil, fmt.Errorf("fila %d: códigos inválidos (departamento %q, municipio %q)", n, dep, mun)
		}
		if vistos[mun] {
			continue
		}
		vistos[mun] = true
		res = append(res, municipio{codigo: mun, nombre: titulo(campo("munNom")), depCodigo: dep, departamento: titulo(campo("depNom"))})
	}
	slices.SortFunc(res, func(a, b municipio) int { return strings.Compare(a.codigo, b.codigo) })
	if len(res) < 1000 {
		return nil, fmt.Errorf("solo %d municipios: el archivo no parece la DIVIPOLA completa", len(res))
	}
	return res, nil
}

func soloDigitos(s string) string {
	return strings.Map(func(r rune) rune {
		if r >= '0' && r <= '9' {
			return r
		}
		return -1
	}, s)
}

// titulo: "SAN JUAN DE PASTO" → "San Juan De Pasto"; respeta lo que ya viene en mayúsculas y minúsculas.
func titulo(s string) string {
	if s != strings.ToUpper(s) {
		return s
	}
	conectores := map[string]bool{"de": true, "del": true, "la": true, "las": true, "los": true, "el": true, "y": true, "e": true}
	palabras := strings.Fields(strings.ToLower(s))
	for i, p := range palabras {
		switch {
		case strings.Contains(strings.TrimRight(p, ".,"), "."):
			// Siglas con puntos: "d.c." → "D.C."
			palabras[i] = strings.ToUpper(p)
		case i > 0 && conectores[p]:
			// "Archipiélago de San Andrés, Providencia y Santa Catalina"
		default:
			r := []rune(p)
			r[0] = unicode.ToUpper(r[0])
			palabras[i] = string(r)
		}
	}
	return strings.Join(palabras, " ")
}

func sql(s string) string { return "'" + strings.ReplaceAll(s, "'", "''") + "'" }

func escribir(w io.Writer, ms []municipio) {
	fmt.Fprintln(w, "-- Municipios de Colombia (DIVIPOLA del DANE). Generado con cmd/divipola; no se edita a mano.")
	fmt.Fprintln(w, "-- Fuente: datos.gov.co, \"DIVIPOLA - Códigos municipios\" (gdxc-w37w).")
	fmt.Fprintln(w)
	fmt.Fprintln(w, "-- +goose Up")
	fmt.Fprintln(w, "INSERT INTO municipios (codigo, nombre, departamento_codigo, departamento) VALUES")
	for i, m := range ms {
		fin := ","
		if i == len(ms)-1 {
			fin = ""
		}
		fmt.Fprintf(w, "    (%s, %s, %s, %s)%s\n", sql(m.codigo), sql(m.nombre), sql(m.depCodigo), sql(m.departamento), fin)
	}
	fmt.Fprintln(w, "ON CONFLICT (codigo) DO UPDATE SET nombre = EXCLUDED.nombre, departamento = EXCLUDED.departamento;")
	fmt.Fprintln(w)
	fmt.Fprintln(w, "-- +goose Down")
	fmt.Fprintln(w, "-- Se borran solo si ningún cliente los usa.")
	fmt.Fprintln(w, "DELETE FROM municipios m WHERE NOT EXISTS (SELECT 1 FROM clientes c WHERE c.municipio_codigo = m.codigo);")
}
