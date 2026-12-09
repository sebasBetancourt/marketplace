package auth

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"

	"golang.org/x/crypto/argon2"
)

// Parámetros de Argon2id. Mínimo recomendado por OWASP: 19 MiB, 2 iteraciones.
// Se guardan dentro del hash, así que se pueden subir después sin invalidar
// las contraseñas existentes.
const (
	argonMemoriaKiB  = 19 * 1024
	argonIteraciones = 2
	argonHilos       = 1
	argonLargoSal    = 16
	argonLargoHash   = 32

	PasswordMinimo = 10
	passwordMaximo = 128 // evita que un password gigante se use para gastar CPU
)

var (
	ErrPasswordCorto = fmt.Errorf("la contraseña debe tener al menos %d caracteres", PasswordMinimo)
	ErrPasswordLargo = fmt.Errorf("la contraseña no puede tener más de %d caracteres", passwordMaximo)
	errHashInvalido  = errors.New("hash de contraseña con formato inválido")
)

// hashFalso se compara cuando el usuario no existe, para que el login tarde lo
// mismo y no revele qué emails o celulares están registrados.
var hashFalso = mustHash("contraseña-que-nadie-tiene")

func ValidarPassword(p string) error {
	switch {
	case len([]rune(p)) < PasswordMinimo:
		return ErrPasswordCorto
	case len(p) > passwordMaximo:
		return ErrPasswordLargo
	}
	return nil
}

// HashPassword devuelve el formato PHC: $argon2id$v=19$m=...,t=...,p=...$sal$hash
func HashPassword(p string) (string, error) {
	sal := make([]byte, argonLargoSal)
	if _, err := rand.Read(sal); err != nil {
		return "", err
	}
	hash := argon2.IDKey([]byte(p), sal, argonIteraciones, argonMemoriaKiB, argonHilos, argonLargoHash)
	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s",
		argon2.Version, argonMemoriaKiB, argonIteraciones, argonHilos,
		base64.RawStdEncoding.EncodeToString(sal),
		base64.RawStdEncoding.EncodeToString(hash),
	), nil
}

func VerificarPassword(p, codificado string) (bool, error) {
	partes := strings.Split(codificado, "$")
	if len(partes) != 6 || partes[1] != "argon2id" {
		return false, errHashInvalido
	}

	var version int
	if _, err := fmt.Sscanf(partes[2], "v=%d", &version); err != nil || version != argon2.Version {
		return false, errHashInvalido
	}

	var memoria, iteraciones uint32
	var hilos uint8
	if _, err := fmt.Sscanf(partes[3], "m=%d,t=%d,p=%d", &memoria, &iteraciones, &hilos); err != nil {
		return false, errHashInvalido
	}

	sal, err := base64.RawStdEncoding.DecodeString(partes[4])
	if err != nil {
		return false, errHashInvalido
	}
	esperado, err := base64.RawStdEncoding.DecodeString(partes[5])
	if err != nil {
		return false, errHashInvalido
	}

	if len(p) > passwordMaximo {
		return false, nil
	}

	calculado := argon2.IDKey([]byte(p), sal, iteraciones, memoria, hilos, uint32(len(esperado)))
	return subtle.ConstantTimeCompare(calculado, esperado) == 1, nil
}

func mustHash(p string) string {
	h, err := HashPassword(p)
	if err != nil {
		panic(err)
	}
	return h
}
