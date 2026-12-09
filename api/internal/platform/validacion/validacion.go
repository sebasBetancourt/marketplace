// Package validacion define el error de datos inválidos que viaja hasta la
// respuesta HTTP con el campo que falló, para que el formulario lo marque.
package validacion

import (
	"errors"
	"fmt"
	"strings"
	"unicode"
	"unicode/utf8"
)

type Error struct {
	Campo   string
	Mensaje string
}

func (e *Error) Error() string {
	if e.Campo == "" {
		return e.Mensaje
	}
	return e.Campo + ": " + e.Mensaje
}

func Nuevo(campo, mensaje string) *Error {
	return &Error{Campo: campo, Mensaje: mensaje}
}

func Nuevof(campo, formato string, args ...any) *Error {
	return &Error{Campo: campo, Mensaje: fmt.Sprintf(formato, args...)}
}

// Como extrae el error de validación de una cadena de errores.
func Como(err error) (*Error, bool) {
	var v *Error
	ok := errors.As(err, &v)
	return v, ok
}

// Texto limpia y valida un texto libre que viene del usuario: quita espacios
// en los extremos, exige UTF-8 válido, rechaza caracteres de control (incluido
// el byte nulo, que Postgres no acepta en text) y limita el largo.
func Texto(campo, valor string, maximo int, obligatorio bool) (string, error) {
	v := strings.TrimSpace(valor)
	if v == "" {
		if obligatorio {
			return "", Nuevo(campo, "Este campo es obligatorio")
		}
		return "", nil
	}
	if !utf8.ValidString(v) {
		return "", Nuevo(campo, "Contiene caracteres no válidos")
	}
	for _, r := range v {
		if unicode.IsControl(r) && r != '\n' && r != '\t' {
			return "", Nuevo(campo, "Contiene caracteres no válidos")
		}
	}
	if utf8.RuneCountInString(v) > maximo {
		return "", Nuevof(campo, "No puede tener más de %d caracteres", maximo)
	}
	return v, nil
}

// EscaparLike escapa los comodines de LIKE/ILIKE (% y _) para que una
// búsqueda los trate como texto y no como patrón.
func EscaparLike(s string) string {
	return escaparLike.Replace(s)
}

var escaparLike = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
