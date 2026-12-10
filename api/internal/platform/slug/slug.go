// Package slug convierte nombres en identificadores para URLs:
// "Ferretería Ñandú & Cía." → "ferreteria-nandu-cia".
package slug

import (
	"strings"
	"unicode"

	"golang.org/x/text/unicode/norm"
)

const maximo = 60

func Desde(texto string) string {
	var b strings.Builder
	guion := false
	// NFD separa las tildes de las letras ("á" → "a" + tilde) para poder quitarlas.
	for _, r := range norm.NFD.String(strings.ToLower(texto)) {
		switch {
		case unicode.Is(unicode.Mn, r):
			// tilde o diéresis: se descarta
		case r == 'ñ':
			b.WriteRune('n')
			guion = false
		case (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9'):
			b.WriteRune(r)
			guion = false
		default:
			if !guion && b.Len() > 0 {
				b.WriteByte('-')
				guion = true
			}
		}
		if b.Len() >= maximo {
			break
		}
	}
	return strings.Trim(b.String(), "-")
}
