package archivos

// Almacenamiento privado (docs/plan-fase5-mostrador-caja.md, hallazgo 4): los
// soportes de egresos (facturas con NIT y valores) no son públicos como las
// fotos de producto. No hay ruta que los sirva por su nombre: el módulo que los
// usa revisa la sesión y el permiso y después llama a Servir.

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
)

const maxBytesPrivado = 10 << 20 // 10 MiB: un PDF escaneado pesa más que una foto

var (
	ErrSoporteMuyGrande = errors.New("el archivo pesa más de 10 MB")
	ErrSoporteTipo      = errors.New("solo se aceptan fotos (JPEG, PNG o WebP) o PDF")
	ErrFotoTipo         = errors.New("solo se aceptan fotos (JPEG, PNG o WebP)")
	nombrePrivadoValido = regexp.MustCompile(`^[0-9a-f]{32}\.(jpg|png|webp|pdf|xml)$`)
)

type Privado struct {
	dir string
}

func NuevoPrivado(dir string) (*Privado, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	return &Privado{dir: dir}, nil
}

// Guardar comprueba el tipo real (no la extensión ni el Content-Type que manda
// el navegador) y devuelve un nombre opaco generado aquí.
func (a *Privado) Guardar(r io.Reader) (string, error) {
	datos, err := io.ReadAll(io.LimitReader(r, maxBytesPrivado+1))
	if err != nil {
		return "", err
	}
	if len(datos) > maxBytesPrivado {
		return "", ErrSoporteMuyGrande
	}
	ext, err := extensionDe(datos)
	if errors.Is(err, ErrTipo) {
		if len(datos) < 5 || string(datos[:5]) != "%PDF-" {
			return "", ErrSoporteTipo
		}
		ext, err = ".pdf", nil
	}
	if err != nil {
		return "", err
	}
	return a.escribir(datos, ext)
}

// GuardarFoto es Guardar solo para imágenes (la prueba de entrega).
func (a *Privado) GuardarFoto(r io.Reader) (string, error) {
	datos, err := io.ReadAll(io.LimitReader(r, maxBytesPrivado+1))
	if err != nil {
		return "", err
	}
	if len(datos) > maxBytesPrivado {
		return "", ErrSoporteMuyGrande
	}
	ext, err := extensionDe(datos)
	if errors.Is(err, ErrTipo) {
		return "", ErrFotoTipo
	}
	if err != nil {
		return "", err
	}
	return a.escribir(datos, ext)
}

func (a *Privado) escribir(datos []byte, ext string) (string, error) {
	id := make([]byte, 16)
	if _, err := rand.Read(id); err != nil {
		return "", err
	}
	nombre := hex.EncodeToString(id) + ext
	tmp := filepath.Join(a.dir, "."+nombre+".tmp")
	if err := os.WriteFile(tmp, datos, 0o600); err != nil {
		return "", err
	}
	if err := os.Rename(tmp, filepath.Join(a.dir, nombre)); err != nil {
		_ = os.Remove(tmp)
		return "", err
	}
	return nombre, nil
}

// GuardarDocumento guarda un PDF o un XML que la API trajo de un proveedor
// (Factus), no de un usuario: el tipo lo dice quien llama.
func (a *Privado) GuardarDocumento(datos []byte, ext string) (string, error) {
	if ext != ".pdf" && ext != ".xml" {
		return "", ErrSoporteTipo
	}
	if len(datos) > 4*maxBytesPrivado {
		return "", ErrSoporteMuyGrande
	}
	return a.escribir(datos, ext)
}

// Borrar quita un soporte que no alcanzó a guardarse en la base (la transacción falló).
func (a *Privado) Borrar(nombre string) error {
	if !nombrePrivadoValido.MatchString(nombre) {
		return nil
	}
	err := os.Remove(filepath.Join(a.dir, nombre))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}

// Servir responde el soporte. Quien llama ya revisó sesión, cuenta, sucursal y
// permiso. Las fotos se ven en el navegador; los PDF se descargan (un PDF puede
// traer scripts y no debe abrirse dentro del sitio). Nada queda en cachés.
func (a *Privado) Servir(w http.ResponseWriter, r *http.Request, nombre, descarga string) {
	if !nombrePrivadoValido.MatchString(nombre) {
		http.NotFound(w, r)
		return
	}
	f, err := os.Open(filepath.Join(a.dir, nombre))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || info.IsDir() {
		http.NotFound(w, r)
		return
	}
	ext := filepath.Ext(nombre)
	switch ext {
	case ".pdf":
		w.Header().Set("Content-Type", "application/pdf")
		w.Header().Set("Content-Disposition", `attachment; filename="`+descarga+`.pdf"`)
	case ".xml":
		w.Header().Set("Content-Type", "application/xml")
		w.Header().Set("Content-Disposition", `attachment; filename="`+descarga+`.xml"`)
	default:
		w.Header().Set("Content-Type", tipoDeExt(ext))
		w.Header().Set("Content-Disposition", `inline; filename="`+descarga+ext+`"`)
	}
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'")
	http.ServeContent(w, r, nombre, info.ModTime(), f)
}
