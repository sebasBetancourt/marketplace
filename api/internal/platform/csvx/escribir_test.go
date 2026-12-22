package csvx

import (
	"bytes"
	"testing"
)

func TestEscritor(t *testing.T) {
	var b bytes.Buffer
	e, err := NuevoEscritor(&b)
	if err != nil {
		t.Fatal(err)
	}
	_ = e.Fila(Texto("=HYPERLINK(\"x\")"), Texto("-3"), Numero(-3), Texto("Pérez; Hijos"), Texto("@SUM"), Texto("ok"))
	_ = e.Terminar()
	want := "\xef\xbb\xbf\"'=HYPERLINK(\"\"x\"\")\";'-3;-3;\"Pérez; Hijos\";'@SUM;ok\n"
	if b.String() != want {
		t.Fatalf("\n got %q\nwant %q", b.String(), want)
	}
}
