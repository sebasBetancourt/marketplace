package auth

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"crypto/subtle"
	"encoding/base32"
	"encoding/binary"
	"fmt"
	"net/url"
	"time"
)

// TOTP según RFC 6238, con los parámetros que usan Google Authenticator, Authy
// y similares: HMAC-SHA1, 6 dígitos, pasos de 30 segundos.
const (
	totpPeriodo    = 30
	totpDigitos    = 6
	totpLargo      = 20 // bytes del secreto (160 bits, lo que recomienda el RFC 4226)
	totpTolerancia = 1  // acepta el paso anterior y el siguiente por desfase de reloj
	totpEmisor     = "Marketplace"
)

var base32SinRelleno = base32.StdEncoding.WithPadding(base32.NoPadding)

func nuevoSecretoTOTP() ([]byte, error) {
	s := make([]byte, totpLargo)
	_, err := rand.Read(s)
	return s, err
}

// urlTOTP es lo que el dashboard convierte en código QR para escanear con la app.
func urlTOTP(secreto []byte, cuenta string) string {
	v := url.Values{}
	v.Set("secret", base32SinRelleno.EncodeToString(secreto))
	v.Set("issuer", totpEmisor)
	v.Set("algorithm", "SHA1")
	v.Set("digits", fmt.Sprint(totpDigitos))
	v.Set("period", fmt.Sprint(totpPeriodo))
	etiqueta := url.PathEscape(totpEmisor + ":" + cuenta)
	return "otpauth://totp/" + etiqueta + "?" + v.Encode()
}

func pasoTOTP(t time.Time) int64 {
	return t.Unix() / totpPeriodo
}

func codigoTOTP(secreto []byte, paso int64) string {
	var msg [8]byte
	binary.BigEndian.PutUint64(msg[:], uint64(paso))

	mac := hmac.New(sha1.New, secreto)
	mac.Write(msg[:])
	sum := mac.Sum(nil)

	// Truncamiento dinámico (RFC 4226, sección 5.3).
	offset := sum[len(sum)-1] & 0x0f
	bin := binary.BigEndian.Uint32(sum[offset:offset+4]) & 0x7fffffff

	return fmt.Sprintf("%0*d", totpDigitos, bin%1_000_000)
}

// verificarTOTP devuelve el paso que coincidió, para guardarlo y que el mismo
// código no se pueda usar dos veces.
func verificarTOTP(secreto []byte, codigo string, ahora time.Time) (int64, bool) {
	if len(codigo) != totpDigitos {
		return 0, false
	}
	actual := pasoTOTP(ahora)
	for d := int64(-totpTolerancia); d <= totpTolerancia; d++ {
		paso := actual + d
		if subtle.ConstantTimeCompare([]byte(codigoTOTP(secreto, paso)), []byte(codigo)) == 1 {
			return paso, true
		}
	}
	return 0, false
}
