package archivos

import (
	"bytes"
	"errors"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPrivadoGuardarYServir(t *testing.T) {
	dir := t.TempDir()
	a, err := NuevoPrivado(dir)
	if err != nil {
		t.Fatal(err)
	}

	pdf, err := a.Guardar(strings.NewReader("%PDF-1.7\n%prueba"))
	if err != nil || !strings.HasSuffix(pdf, ".pdf") {
		t.Fatalf("PDF: %q, %v", pdf, err)
	}
	png, err := a.Guardar(bytes.NewReader([]byte("\x89PNG\r\n\x1a\nresto")))
	if err != nil || !strings.HasSuffix(png, ".png") {
		t.Fatalf("PNG: %q, %v", png, err)
	}
	if info, _ := os.Stat(filepath.Join(dir, pdf)); info.Mode().Perm() != 0o600 {
		t.Errorf("permisos del archivo: %v", info.Mode().Perm())
	}

	// Un HTML con extensión de PDF no pasa: se mira el contenido.
	if _, err := a.Guardar(strings.NewReader("<html><script>alert(1)</script>")); !errors.Is(err, ErrSoporteTipo) {
		t.Errorf("HTML: esperaba ErrSoporteTipo, obtuve %v", err)
	}
	if _, err := a.Guardar(bytes.NewReader(make([]byte, maxBytesPrivado+1))); !errors.Is(err, ErrSoporteMuyGrande) {
		t.Errorf("grande: esperaba ErrSoporteMuyGrande, obtuve %v", err)
	}

	w := httptest.NewRecorder()
	a.Servir(w, httptest.NewRequest("GET", "/", nil), pdf, "soporte-egreso-1")
	h := w.Result().Header
	if w.Code != 200 || h.Get("Content-Type") != "application/pdf" ||
		!strings.HasPrefix(h.Get("Content-Disposition"), "attachment;") || h.Get("Cache-Control") != "private, no-store" {
		t.Errorf("PDF servido: %d %v", w.Code, h)
	}
	w = httptest.NewRecorder()
	a.Servir(w, httptest.NewRequest("GET", "/", nil), png, "soporte-egreso-2")
	if w.Code != 200 || w.Result().Header.Get("Content-Type") != "image/png" ||
		!strings.HasPrefix(w.Result().Header.Get("Content-Disposition"), "inline;") {
		t.Errorf("PNG servido: %d %v", w.Code, w.Result().Header)
	}

	// Un nombre que intenta salir de la carpeta no se abre.
	w = httptest.NewRecorder()
	a.Servir(w, httptest.NewRequest("GET", "/", nil), "../../etc/passwd", "x")
	if w.Code != 404 {
		t.Errorf("ruta fuera de la carpeta: %d", w.Code)
	}

	if err := a.Borrar(pdf); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, pdf)); !os.IsNotExist(err) {
		t.Error("el PDF no se borró")
	}
}
