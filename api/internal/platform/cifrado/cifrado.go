// Package cifrado cifra secretos que la aplicación guarda en la base de datos
// (por ejemplo, el secreto TOTP). Usa AES-256-GCM: si alguien roba la base de
// datos sin la llave, no puede leerlos ni alterarlos sin que se note.
package cifrado

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"errors"
	"fmt"
)

var ErrDatosInvalidos = errors.New("datos cifrados inválidos o alterados")

type Cifrador struct {
	aead cipher.AEAD
}

// Nuevo recibe una llave de 32 bytes (AUTH_ENCRYPTION_KEY).
func Nuevo(llave []byte) (Cifrador, error) {
	if len(llave) != 32 {
		return Cifrador{}, fmt.Errorf("la llave debe tener 32 bytes, tiene %d", len(llave))
	}
	bloque, err := aes.NewCipher(llave)
	if err != nil {
		return Cifrador{}, err
	}
	aead, err := cipher.NewGCM(bloque)
	if err != nil {
		return Cifrador{}, err
	}
	return Cifrador{aead: aead}, nil
}

// Cifrar devuelve nonce || texto cifrado. contexto (por ejemplo "totp:42") se
// autentica pero no se cifra: un secreto copiado a otra fila no descifra.
func (c Cifrador) Cifrar(texto, contexto []byte) ([]byte, error) {
	nonce := make([]byte, c.aead.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	return c.aead.Seal(nonce, nonce, texto, contexto), nil
}

func (c Cifrador) Descifrar(datos, contexto []byte) ([]byte, error) {
	n := c.aead.NonceSize()
	if len(datos) < n {
		return nil, ErrDatosInvalidos
	}
	texto, err := c.aead.Open(nil, datos[:n], datos[n:], contexto)
	if err != nil {
		return nil, ErrDatosInvalidos
	}
	return texto, nil
}
