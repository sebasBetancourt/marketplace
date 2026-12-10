// Package categorias administra las categorías del catálogo. Son globales (las
// mismas para todos los proveedores) para que las ferreterías puedan comparar
// productos parecidos, y las administra el superadmin.
//
// Hay dos niveles: categoría y subcategoría. No se borran: los productos las
// referencian, así que se desactivan.
package categorias

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/slug"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

const maxNombre = 100

type Service struct {
	pool  *pgxpool.Pool
	q     *db.Queries
	audit *auditoria.Registrador
}

func NuevoService(pool *pgxpool.Pool, audit *auditoria.Registrador) *Service {
	return &Service{pool: pool, q: db.New(pool), audit: audit}
}

type Categoria struct {
	ID        int64
	Nombre    string
	Slug      string
	PadreID   *int64
	Activa    bool
	Productos int64 // solo en la vista de administración
}

// Activas es la lista pública: la usan la tienda y el selector de la ficha de producto.
func (s *Service) Activas(ctx context.Context) ([]Categoria, error) {
	filas, err := s.q.ListarCategorias(ctx)
	if err != nil {
		return nil, err
	}
	res := make([]Categoria, len(filas))
	for i, f := range filas {
		res[i] = Categoria{ID: f.ID, Nombre: f.Nombre, Slug: f.Slug, PadreID: ptrInt8(f.PadreID), Activa: true}
	}
	return res, nil
}

// Todas incluye las inactivas y cuántos productos tiene cada una.
func (s *Service) Todas(ctx context.Context) ([]Categoria, error) {
	filas, err := s.q.ListarCategoriasAdmin(ctx)
	if err != nil {
		return nil, err
	}
	res := make([]Categoria, len(filas))
	for i, f := range filas {
		res[i] = Categoria{
			ID: f.ID, Nombre: f.Nombre, Slug: f.Slug, PadreID: ptrInt8(f.PadreID), Activa: f.Activa, Productos: f.Productos,
		}
	}
	return res, nil
}

type Datos struct {
	Nombre  string
	PadreID *int64
	Activa  bool
}

func (s *Service) Crear(ctx context.Context, actor auth.Sesion, d Datos, m auth.Meta) (Categoria, error) {
	nombre, err := validacion.Texto("nombre", d.Nombre, maxNombre, true)
	if err != nil {
		return Categoria{}, err
	}
	if err := s.validarPadre(ctx, 0, d.PadreID); err != nil {
		return Categoria{}, err
	}
	slugLibre, err := s.slugLibre(ctx, nombre)
	if err != nil {
		return Categoria{}, err
	}

	var id int64
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		id, err = q.CrearCategoria(ctx, db.CrearCategoriaParams{Nombre: nombre, Slug: slugLibre, PadreID: pgInt8(d.PadreID)})
		if err != nil {
			return err
		}
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &actor.UsuarioID, Accion: auditoria.CategoriaCreada, Entidad: "categoria", EntidadID: &id,
			IP: m.IP, UserAgent: m.UserAgent, Datos: map[string]any{"nombre": nombre},
		})
		return nil
	})
	if err != nil {
		return Categoria{}, err
	}
	return s.obtener(ctx, id)
}

func (s *Service) Editar(ctx context.Context, actor auth.Sesion, id int64, d Datos, m auth.Meta) (Categoria, error) {
	actual, err := s.q.ObtenerCategoria(ctx, id)
	if database.NoEncontrado(err) {
		return Categoria{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return Categoria{}, err
	}
	nombre, err := validacion.Texto("nombre", d.Nombre, maxNombre, true)
	if err != nil {
		return Categoria{}, err
	}
	if err := s.validarPadre(ctx, id, d.PadreID); err != nil {
		return Categoria{}, err
	}

	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		if err := q.ActualizarCategoria(ctx, db.ActualizarCategoriaParams{
			ID: id, Nombre: nombre, PadreID: pgInt8(d.PadreID), Activa: d.Activa,
		}); err != nil {
			return err
		}
		cambios := map[string]any{}
		if actual.Nombre != nombre {
			cambios["nombre"] = nombre
		}
		if actual.Activa != d.Activa {
			cambios["activa"] = d.Activa
		}
		if !igual(ptrInt8(actual.PadreID), d.PadreID) {
			cambios["padre_id"] = d.PadreID
		}
		s.audit.RegistrarCon(ctx, q, auditoria.Evento{
			UsuarioID: &actor.UsuarioID, Accion: auditoria.CategoriaEditada, Entidad: "categoria", EntidadID: &id,
			IP: m.IP, UserAgent: m.UserAgent, Datos: cambios,
		})
		return nil
	})
	if err != nil {
		return Categoria{}, err
	}
	return s.obtener(ctx, id)
}

// validarPadre mantiene el árbol en dos niveles: el padre debe existir, ser
// una categoría principal (sin padre) y no ser la misma categoría; y una
// categoría que ya tiene subcategorías no puede pasar a ser subcategoría.
func (s *Service) validarPadre(ctx context.Context, id int64, padreID *int64) error {
	if padreID == nil {
		return nil
	}
	if *padreID == id {
		return validacion.Nuevo("padre_id", "Una categoría no puede estar dentro de sí misma")
	}
	padre, err := s.q.ObtenerCategoria(ctx, *padreID)
	if database.NoEncontrado(err) {
		return validacion.Nuevo("padre_id", "La categoría principal no existe")
	}
	if err != nil {
		return err
	}
	if padre.PadreID.Valid {
		return validacion.Nuevo("padre_id", "Solo hay dos niveles: elige una categoría principal")
	}
	if id != 0 {
		hijas, err := s.q.ContarSubcategorias(ctx, pgInt8(&id))
		if err != nil {
			return err
		}
		if hijas > 0 {
			return validacion.Nuevo("padre_id", "Esta categoría tiene subcategorías: no puede ser subcategoría de otra")
		}
	}
	return nil
}

func (s *Service) slugLibre(ctx context.Context, nombre string) (string, error) {
	base := slug.Desde(nombre)
	if base == "" {
		base = "categoria"
	}
	for i := 1; i <= 50; i++ {
		candidato := base
		if i > 1 {
			candidato = fmt.Sprintf("%s-%d", base, i)
		}
		existe, err := s.q.ExisteSlugCategoria(ctx, candidato)
		if err != nil {
			return "", err
		}
		if !existe {
			return candidato, nil
		}
	}
	return "", validacion.Nuevo("nombre", "Ya hay muchas categorías con ese nombre")
}

func (s *Service) obtener(ctx context.Context, id int64) (Categoria, error) {
	todas, err := s.Todas(ctx)
	if err != nil {
		return Categoria{}, err
	}
	for _, c := range todas {
		if c.ID == id {
			return c, nil
		}
	}
	return Categoria{}, auth.ErrNoEncontrado
}

func igual(a, b *int64) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

func pgInt8(v *int64) pgtype.Int8 {
	if v == nil {
		return pgtype.Int8{}
	}
	return pgtype.Int8{Int64: *v, Valid: true}
}

func ptrInt8(v pgtype.Int8) *int64 {
	if !v.Valid {
		return nil
	}
	return &v.Int64
}
