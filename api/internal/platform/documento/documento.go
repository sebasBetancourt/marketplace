// Package documento valida y normaliza los datos fiscales de un cliente
// (docs/plan-fase2-clientes.md): tipo y número de documento con su dígito de
// verificación, responsabilidades fiscales y tributo, según lo que pide Factus.
//
// Los errores son de validación (validacion.Error) con el campo que falló, para
// que el formulario lo marque.
package documento

import (
	"slices"
	"strconv"
	"strings"

	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

// Tipo de documento (Factus identification_document_code).
type Tipo string

const (
	Cedula              Tipo = "13"
	CedulaExtranjeria   Tipo = "22"
	NIT                 Tipo = "31"
	Pasaporte           Tipo = "41"
	DocumentoExtranjero Tipo = "42"
	PEP                 Tipo = "47"
	PPT                 Tipo = "48"
)

var nombres = map[Tipo]string{
	Cedula:              "Cédula de ciudadanía",
	CedulaExtranjeria:   "Cédula de extranjería",
	NIT:                 "NIT",
	Pasaporte:           "Pasaporte",
	DocumentoExtranjero: "Documento de identificación extranjero",
	PEP:                 "PEP",
	PPT:                 "PPT (Permiso por Protección Temporal)",
}

func (t Tipo) Valido() bool { _, ok := nombres[t]; return ok }

func (t Tipo) Nombre() string { return nombres[t] }

// alfanumerico: pasaporte y documentos extranjeros pueden llevar letras.
func (t Tipo) alfanumerico() bool { return t == Pasaporte || t == DocumentoExtranjero }

// Pesos de la DIAN para el dígito de verificación, del dígito de la derecha a la izquierda.
var pesos = []int{3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71}

// DigitoVerificacion calcula el DV de un NIT (solo dígitos, máximo 15) con el
// algoritmo de la DIAN: suma ponderada, módulo 11; si el residuo es 0 o 1 ese es
// el DV, si no, 11 menos el residuo.
func DigitoVerificacion(nit string) (int, bool) {
	if nit == "" || len(nit) > len(pesos) {
		return 0, false
	}
	suma := 0
	for i := range len(nit) {
		c := nit[len(nit)-1-i]
		if c < '0' || c > '9' {
			return 0, false
		}
		suma += int(c-'0') * pesos[i]
	}
	r := suma % 11
	if r < 2 {
		return r, true
	}
	return 11 - r, true
}

// Documento ya validado. DV solo para NIT.
type Documento struct {
	Tipo   Tipo
	Numero string
	DV     *int
}

// Normalizar limpia lo que escribe el usuario y valida el número:
//   - quita puntos, comas y espacios ("900.123.456" → "900123456");
//   - en un NIT, separa el DV pegado con guion ("900123456-7");
//   - si viene un DV (pegado o en dvEscrito) y no coincide con el calculado,
//     devuelve un error con el correcto, sin corregirlo en silencio.
//
// campo es el nombre del campo para el error (ej. "numero_documento").
func Normalizar(tipo Tipo, texto string, dvEscrito *int, campo string) (Documento, error) {
	if !tipo.Valido() {
		return Documento{}, validacion.Nuevo("tipo_documento", "Elige el tipo de documento")
	}
	limpio := strings.Map(func(r rune) rune {
		switch r {
		case '.', ',', ' ', '\t':
			return -1
		}
		return r
	}, strings.TrimSpace(texto))

	if tipo == NIT {
		if i := strings.IndexByte(limpio, '-'); i >= 0 {
			pegado, err := strconv.Atoi(limpio[i+1:])
			if err != nil || len(limpio[i+1:]) != 1 {
				return Documento{}, validacion.Nuevo(campo, "Escribe el NIT sin el dígito de verificación, o con un solo dígito después del guion")
			}
			if dvEscrito != nil && *dvEscrito != pegado {
				return Documento{}, validacion.Nuevo("dv", "El dígito de verificación no coincide con el que va después del guion")
			}
			dvEscrito = &pegado
			limpio = limpio[:i]
		}
	} else {
		limpio = strings.ReplaceAll(limpio, "-", "")
	}

	if limpio == "" {
		return Documento{}, validacion.Nuevo(campo, "Escribe el número de documento")
	}
	if tipo.alfanumerico() {
		limpio = strings.ToUpper(limpio)
		for _, r := range limpio {
			if (r < '0' || r > '9') && (r < 'A' || r > 'Z') {
				return Documento{}, validacion.Nuevo(campo, "Usa solo letras y números")
			}
		}
		if len(limpio) < 3 || len(limpio) > 20 {
			return Documento{}, validacion.Nuevo(campo, "El número debe tener entre 3 y 20 caracteres")
		}
		return Documento{Tipo: tipo, Numero: limpio}, nil
	}
	for _, r := range limpio {
		if r < '0' || r > '9' {
			return Documento{}, validacion.Nuevo(campo, "Usa solo números")
		}
	}
	// Sin ceros a la izquierda: "0900123456" y "900123456" son el mismo documento.
	limpio = strings.TrimLeft(limpio, "0")
	minimo, maximo := 3, 15
	if tipo == NIT {
		minimo = 6
	}
	if len(limpio) < minimo || len(limpio) > maximo {
		return Documento{}, validacion.Nuevof(campo, "El número debe tener entre %d y %d dígitos", minimo, maximo)
	}

	d := Documento{Tipo: tipo, Numero: limpio}
	if tipo != NIT {
		if dvEscrito != nil {
			return Documento{}, validacion.Nuevo("dv", "El dígito de verificación solo aplica al NIT")
		}
		return d, nil
	}
	calculado, _ := DigitoVerificacion(limpio)
	if dvEscrito != nil && *dvEscrito != calculado {
		return Documento{}, validacion.Nuevof("dv", "El dígito de verificación de %s es %d", limpio, calculado)
	}
	d.DV = &calculado
	return d, nil
}

// Texto: "900123456-8" o "1085123456" (para mostrar y exportar).
func (d Documento) Texto() string {
	if d.DV != nil {
		return d.Numero + "-" + strconv.Itoa(*d.DV)
	}
	return d.Numero
}

// Responsabilidades fiscales (Factus responsibilities). R-99-PN = no aplica.
var Responsabilidades = map[string]string{
	"O-13":    "Gran contribuyente",
	"O-15":    "Autorretenedor",
	"O-23":    "Agente de retención IVA",
	"O-47":    "Régimen simple de tributación",
	"R-99-PN": "No aplica (otros)",
}

// NormalizarResponsabilidades valida, quita repetidos y ordena. Vacío o
// "R-99-PN" sola = no aplica. R-99-PN no se combina con otras.
func NormalizarResponsabilidades(rs []string) ([]string, error) {
	var res []string
	for _, r := range rs {
		r = strings.ToUpper(strings.TrimSpace(r))
		if r == "" {
			continue
		}
		if _, ok := Responsabilidades[r]; !ok {
			return nil, validacion.Nuevof("responsabilidades", "Responsabilidad fiscal desconocida: %s", r)
		}
		if !slices.Contains(res, r) {
			res = append(res, r)
		}
	}
	if len(res) == 0 {
		return []string{"R-99-PN"}, nil
	}
	if len(res) > 1 && slices.Contains(res, "R-99-PN") {
		return nil, validacion.Nuevo("responsabilidades", "\"No aplica\" no se combina con otras responsabilidades")
	}
	slices.Sort(res)
	return res, nil
}

// Tributo del cliente (Factus tribute_code): 01 IVA, ZZ no aplica.
func TributoValido(t string) bool { return t == "01" || t == "ZZ" }

// TipoPersona: jurídica o natural (Factus legal_organization_code 1 o 2).
func TipoPersonaValido(t string) bool { return t == "juridica" || t == "natural" }
