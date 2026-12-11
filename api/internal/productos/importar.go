package productos

import (
	"bytes"
	"context"
	"encoding/csv"
	"errors"
	"io"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

const maxFilasCSV = 400

type ErrorImportacion struct {
	Fila    int    `json:"fila"`
	SKU     string `json:"sku"`
	Mensaje string `json:"mensaje"`
}

type ResultadoImportacion struct {
	Creados      int                `json:"creados"`
	Actualizados int                `json:"actualizados"`
	Errores      []ErrorImportacion `json:"errores"`
}

// ImportarCSV crea o actualiza productos por SKU. La categoría se busca por
// nombre (debe existir). El precio vacío queda en "se negocia".
func (s *Service) ImportarCSV(ctx context.Context, actor auth.Sesion, r io.Reader) (ResultadoImportacion, error) {
	if actor.Rol != db.RolUsuarioProveedor || actor.ProveedorID == nil {
		return ResultadoImportacion{}, ErrSoloProveedores
	}
	filas, err := leerCSV(r)
	if err != nil {
		return ResultadoImportacion{}, err
	}

	cats, err := s.q.ListarCategorias(ctx)
	if err != nil {
		return ResultadoImportacion{}, err
	}
	porNombre := map[string]int64{}
	for _, c := range cats {
		porNombre[strings.ToLower(strings.TrimSpace(c.Nombre))] = c.ID
	}

	out := ResultadoImportacion{Errores: []ErrorImportacion{}}
	for _, f := range filas {
		var catID *int64
		if f.categoria != "" {
			id, ok := porNombre[strings.ToLower(f.categoria)]
			if !ok {
				out.Errores = append(out.Errores, ErrorImportacion{Fila: f.fila, SKU: f.sku, Mensaje: "No hay una categoría llamada «" + f.categoria + "». Créala antes de importar."})
				continue
			}
			catID = &id
		}
		d := Datos{
			Nombre: f.nombre, SKU: f.sku, Descripcion: f.descripcion, Marca: f.marca,
			UnidadVenta: f.unidad, CategoriaID: catID, Precio: f.precio, IvaPct: f.iva, Activo: f.activo,
		}
		existente, err := s.q.ObtenerProductoPorSKU(ctx, db.ObtenerProductoPorSKUParams{
			ProveedorID: *actor.ProveedorID, Sku: f.sku,
		})
		if database.NoEncontrado(err) {
			if _, err := s.Crear(ctx, actor, d, 0, auth.Meta{}); err != nil {
				out.Errores = append(out.Errores, ErrorImportacion{Fila: f.fila, SKU: f.sku, Mensaje: mensajeValidacion(err)})
				continue
			}
			out.Creados++
			continue
		}
		if err != nil {
			return out, err
		}
		if _, err := s.Editar(ctx, actor, existente, d, auth.Meta{}); err != nil {
			out.Errores = append(out.Errores, ErrorImportacion{Fila: f.fila, SKU: f.sku, Mensaje: mensajeValidacion(err)})
			continue
		}
		out.Actualizados++
	}
	return out, nil
}

type filaCSV struct {
	fila                           int
	sku, nombre, descripcion, marca, unidad, categoria string
	precio                         *int64
	iva                            int16
	activo                         bool
}

func leerCSV(r io.Reader) ([]filaCSV, error) {
	datos, err := io.ReadAll(io.LimitReader(r, 2<<20+1))
	if err != nil {
		return nil, err
	}
	if len(datos) > 2<<20 {
		return nil, validacion.Nuevo("csv", "El archivo pesa más de 2 MB")
	}
	datos = bytes.TrimPrefix(datos, []byte{0xef, 0xbb, 0xbf})
	if !utf8.Valid(datos) {
		return nil, validacion.Nuevo("csv", "El archivo debe estar en UTF-8")
	}
	sep := ','
	primera := string(datos)
	if i := strings.IndexAny(primera, "\r\n"); i >= 0 {
		primera = primera[:i]
	}
	if strings.Count(primera, ";") > strings.Count(primera, ",") {
		sep = ';'
	}
	cr := csv.NewReader(bytes.NewReader(datos))
	cr.Comma = sep
	cr.FieldsPerRecord = -1
	cr.TrimLeadingSpace = true
	recs, err := cr.ReadAll()
	if err != nil {
		return nil, validacion.Nuevo("csv", "No pude leer el CSV. Revisa comillas y columnas.")
	}
	if len(recs) < 2 {
		return nil, validacion.Nuevo("csv", "El CSV no tiene filas de productos")
	}
	idx := map[string]int{}
	for i, h := range recs[0] {
		idx[strings.ToLower(strings.TrimSpace(h))] = i
	}
	if _, ok := idx["sku"]; !ok {
		return nil, validacion.Nuevo("csv", "Falta la columna sku")
	}
	if _, ok := idx["nombre"]; !ok {
		return nil, validacion.Nuevo("csv", "Falta la columna nombre")
	}
	if len(recs)-1 > maxFilasCSV {
		return nil, validacion.Nuevo("csv", "El CSV tiene más de 400 productos. Pártelo en varios archivos.")
	}

	campo := func(rec []string, nombre string) string {
		i, ok := idx[nombre]
		if !ok || i >= len(rec) {
			return ""
		}
		return strings.TrimSpace(rec[i])
	}

	var out []filaCSV
	for n, rec := range recs[1:] {
		sku := campo(rec, "sku")
		nombre := campo(rec, "nombre")
		if sku == "" && nombre == "" {
			continue
		}
		f := filaCSV{
			fila: n + 2, sku: sku, nombre: nombre,
			descripcion: campo(rec, "descripcion"), marca: campo(rec, "marca"),
			unidad: campo(rec, "unidad_venta"), categoria: campo(rec, "categoria"),
			iva: 0, activo: true,
		}
		if v := campo(rec, "iva_pct"); v != "" {
			n, err := strconv.ParseInt(v, 10, 16)
			if err != nil {
				return nil, validacion.Nuevo("csv", "Fila "+strconv.Itoa(f.fila)+": iva_pct debe ser 0, 5 o 19")
			}
			f.iva = int16(n)
		}
		if v := campo(rec, "activo"); v != "" {
			f.activo = v == "true" || v == "1" || strings.EqualFold(v, "sí") || strings.EqualFold(v, "si")
		}
		if v := campo(rec, "precio"); v != "" {
			v = strings.ReplaceAll(strings.ReplaceAll(v, ".", ""), ",", "")
			n, err := strconv.ParseInt(v, 10, 64)
			if err != nil {
				return nil, validacion.Nuevo("csv", "Fila "+strconv.Itoa(f.fila)+": precio inválido")
			}
			f.precio = &n
		}
		out = append(out, f)
	}
	if len(out) == 0 {
		return nil, validacion.Nuevo("csv", "El CSV no tiene filas de productos")
	}
	return out, nil
}

func mensajeValidacion(err error) string {
	var v *validacion.Error
	if errors.As(err, &v) {
		return v.Mensaje
	}
	return err.Error()
}
