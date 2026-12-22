package csvx

import (
	"encoding/csv"
	"io"
	"strconv"
	"strings"
)

// Escritor de los CSV de exportación (informes): UTF-8 con BOM y punto y
// coma, como los abre Excel en español. Las celdas que empiezan por = + - @,
// tabulador o retorno llevan un apóstrofo delante: así Excel no las ejecuta
// como fórmulas (inyección de fórmulas). Los números van aparte, sin escapar.
type Escritor struct {
	w *csv.Writer
}

func NuevoEscritor(w io.Writer) (*Escritor, error) {
	if _, err := w.Write([]byte{0xEF, 0xBB, 0xBF}); err != nil { // BOM UTF-8
		return nil, err
	}
	c := csv.NewWriter(w)
	c.Comma = ';'
	return &Escritor{w: c}, nil
}

// Celda: texto ya escapado contra fórmulas.
func Celda(v string) string {
	if v != "" && strings.ContainsRune("=+-@\t\r", rune(v[0])) {
		return "'" + v
	}
	return v
}

// Fila escribe una fila. Los textos pasan por Celda; para un número negativo
// usa Numero (que no se escapa).
func (e *Escritor) Fila(celdas ...Valor) error {
	fila := make([]string, len(celdas))
	for i, c := range celdas {
		fila[i] = c.texto()
	}
	return e.w.Write(fila)
}

func (e *Escritor) Terminar() error {
	e.w.Flush()
	return e.w.Error()
}

// Valor de una celda: un texto (escapado) o un número (tal cual).
type Valor struct {
	s      string
	numero bool
}

func Texto(s string) Valor { return Valor{s: s} }

func Numero(n int64) Valor { return Valor{s: strconv.FormatInt(n, 10), numero: true} }

func (v Valor) texto() string {
	if v.numero {
		return v.s
	}
	return Celda(v.s)
}
