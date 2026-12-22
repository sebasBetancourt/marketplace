package productos

import (
	"context"
	"errors"
	"github.com/sebasBetancourt/marketplace/api/internal/sucursales"
	"io"
	"strconv"
	"strings"

	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/csvx"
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
func (s *Service) ImportarCSV(ctx context.Context, actor auth.Sesion, sucursalID *int64, r io.Reader) (ResultadoImportacion, error) {
	if actor.ProveedorID == nil {
		return ResultadoImportacion{}, ErrSoloProveedores
	}
	// Todo el archivo va a una sucursal: la elegida en el panel o la principal.
	sucursal, err := sucursales.Resolver(ctx, s.q, actor, sucursalID)
	if err != nil {
		return ResultadoImportacion{}, err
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
			UnidadVenta: f.unidad, UnidadDian: f.unidadDian, CategoriaID: catID, Precio: f.precio, IvaPct: f.iva, Activo: f.activo,
		}
		existente, err := s.q.ObtenerProductoPorSKU(ctx, db.ObtenerProductoPorSKUParams{
			SucursalID: sucursal, Sku: f.sku,
		})
		if database.NoEncontrado(err) {
			if _, err := s.Crear(ctx, actor, &sucursal, d, 0, auth.Meta{}); err != nil {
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
	fila                                                           int
	sku, nombre, descripcion, marca, unidad, unidadDian, categoria string
	precio                                                         *int64
	iva                                                            int16
	activo                                                         bool
}

func leerCSV(r io.Reader) ([]filaCSV, error) {
	t, err := csvx.Leer(r, maxFilasCSV)
	if err != nil {
		return nil, err
	}
	if !t.Tiene("sku") {
		return nil, validacion.Nuevo("csv", "Falta la columna sku")
	}
	if !t.Tiene("nombre") {
		return nil, validacion.Nuevo("csv", "Falta la columna nombre")
	}

	var out []filaCSV
	for n, rec := range t.Filas {
		sku := t.Campo(rec, "sku")
		nombre := t.Campo(rec, "nombre")
		if sku == "" && nombre == "" {
			continue
		}
		f := filaCSV{
			fila: n + 2, sku: sku, nombre: nombre,
			descripcion: t.Campo(rec, "descripcion"), marca: t.Campo(rec, "marca"),
			unidad: t.Campo(rec, "unidad_venta"), unidadDian: strings.ToUpper(t.Campo(rec, "unidad_dian")), categoria: t.Campo(rec, "categoria"),
			iva: 0, activo: true,
		}
		if v := t.Campo(rec, "iva_pct"); v != "" {
			n, err := strconv.ParseInt(v, 10, 16)
			if err != nil {
				return nil, validacion.Nuevo("csv", "Fila "+strconv.Itoa(f.fila)+": iva_pct debe ser 0, 5 o 19")
			}
			f.iva = int16(n)
		}
		if v := t.Campo(rec, "activo"); v != "" {
			f.activo = v == "true" || v == "1" || strings.EqualFold(v, "sí") || strings.EqualFold(v, "si")
		}
		if v := t.Campo(rec, "precio"); v != "" {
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
