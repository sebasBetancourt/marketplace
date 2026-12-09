// Package telefono normaliza números de celular a E.164 (+573001234567).
//
// Todo teléfono pasa por aquí antes de guardarse o buscarse: la base de datos
// rechaza cualquier formato que no sea E.164.
package telefono

import (
	"errors"
	"strconv"

	"github.com/nyaruka/phonenumbers"
)

var ErrInvalido = errors.New("número de teléfono inválido")

type Normalizador struct {
	region string // código ISO de la región por defecto, ej. "CO"
}

// NuevoNormalizador recibe el código de país por defecto sin "+" (ej. "57"),
// que se usa cuando el número se escribe sin código de país.
func NuevoNormalizador(codigoPais string) (Normalizador, error) {
	n, err := strconv.Atoi(codigoPais)
	if err != nil {
		return Normalizador{}, errors.New("código de país inválido")
	}
	region := phonenumbers.GetRegionCodeForCountryCode(n)
	if region == "" || region == "ZZ" {
		return Normalizador{}, errors.New("código de país desconocido")
	}
	return Normalizador{region: region}, nil
}

// Normalizar acepta lo que escribe una persona ("300 123 4567", "+57 300-123-4567",
// "(300) 1234567") y devuelve E.164. Rechaza números que no existen en el plan
// de numeración del país.
func (n Normalizador) Normalizar(entrada string) (string, error) {
	num, err := phonenumbers.Parse(entrada, n.region)
	if err != nil || !phonenumbers.IsValidNumber(num) {
		return "", ErrInvalido
	}
	return phonenumbers.Format(num, phonenumbers.E164), nil
}
