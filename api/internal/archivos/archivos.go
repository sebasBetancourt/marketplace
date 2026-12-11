// Package archivos guarda y sirve las fotos de producto en el disco de la API.
// El cliente nunca elige el nombre del archivo: se genera aquí para no poder
// salir de la carpeta ni pisar otro archivo.
package archivos

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/go-chi/chi/v5"
)

const (
	maxBytes = 5 << 20 // 5 MiB
	// Prefijo de las URLs públicas. El dashboard y la tienda las piden como /api/archivos/...
	PrefijoURL = "/archivos/"
)

var (
	ErrMuyGrande = errors.New("la foto pesa más de 5 MB")
	ErrTipo      = errors.New("solo se aceptan fotos JPEG, PNG o WebP")
	nombreValido    = regexp.MustCompile(`^[0-9a-f]{32}\.(jpg|png|webp)$`)
)

type Almacen struct {
	dir string
}

func Nuevo(dir string) (*Almacen, error) {
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return nil, err
	}
	return &Almacen{dir: dir}, nil
}

// Guardar copia el contenido, comprueba el tipo real (no la extensión) y
// devuelve el nombre generado (uuid + extensión).
func (a *Almacen) Guardar(r io.Reader) (string, error) {
	datos, err := io.ReadAll(io.LimitReader(r, maxBytes+1))
	if err != nil {
		return "", err
	}
	if len(datos) > maxBytes {
		return "", ErrMuyGrande
	}
	ext, err := extensionDe(datos)
	if err != nil {
		return "", err
	}
	id := make([]byte, 16)
	if _, err := rand.Read(id); err != nil {
		return "", err
	}
	nombre := hex.EncodeToString(id) + ext
	tmp := filepath.Join(a.dir, "."+nombre+".tmp")
	if err := os.WriteFile(tmp, datos, 0o640); err != nil {
		return "", err
	}
	if err := os.Rename(tmp, filepath.Join(a.dir, nombre)); err != nil {
		_ = os.Remove(tmp)
		return "", err
	}
	return nombre, nil
}

func (a *Almacen) URL(nombre string) string {
	return PrefijoURL + nombre
}

func (a *Almacen) NombreDeURL(url string) string {
	return strings.TrimPrefix(url, PrefijoURL)
}

func (a *Almacen) Borrar(nombre string) error {
	if !nombreValido.MatchString(nombre) {
		return nil
	}
	err := os.Remove(filepath.Join(a.dir, nombre))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}

// Servir responde GET /archivos/{nombre}. Público: la tienda muestra las fotos
// sin sesión. El nombre es opaco (uuid), no se listan carpetas.
func (a *Almacen) Servir(w http.ResponseWriter, r *http.Request) {
	nombre := chi.URLParam(r, "nombre")
	if !nombreValido.MatchString(nombre) {
		http.NotFound(w, r)
		return
	}
	ruta := filepath.Join(a.dir, nombre)
	f, err := os.Open(ruta)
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
	w.Header().Set("Content-Type", tipoDeExt(filepath.Ext(nombre)))
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	http.ServeContent(w, r, nombre, info.ModTime(), f)
}

func extensionDe(b []byte) (string, error) {
	if len(b) >= 3 && b[0] == 0xff && b[1] == 0xd8 && b[2] == 0xff {
		return ".jpg", nil
	}
	if len(b) >= 8 && string(b[:8]) == "\x89PNG\r\n\x1a\n" {
		return ".png", nil
	}
	if len(b) >= 12 && string(b[:4]) == "RIFF" && string(b[8:12]) == "WEBP" {
		return ".webp", nil
	}
	return "", ErrTipo
}

func tipoDeExt(ext string) string {
	switch ext {
	case ".png":
		return "image/png"
	case ".webp":
		return "image/webp"
	default:
		return "image/jpeg"
	}
}
