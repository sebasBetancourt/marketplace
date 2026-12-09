// Package validacion define el error de datos inválidos que viaja hasta la
// respuesta HTTP con el campo que falló, para que el formulario lo marque.
package validacion

import (
	"errors"
	"fmt"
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
