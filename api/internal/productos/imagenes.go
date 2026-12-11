package productos

import (
	"context"
	"errors"
	"io"
	"strings"

	"github.com/sebasBetancourt/marketplace/api/internal/archivos"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

const maxImagenes = 8

type Imagen struct {
	ID    int64  `json:"id"`
	URL   string `json:"url"`
	Orden int32  `json:"orden"`
}

func (s *Service) imagenesDe(ctx context.Context, ids ...int64) (map[int64][]Imagen, error) {
	if len(ids) == 0 {
		return map[int64][]Imagen{}, nil
	}
	filas, err := s.q.ListarProductoImagenes(ctx, ids)
	if err != nil {
		return nil, err
	}
	res := make(map[int64][]Imagen, len(ids))
	for _, f := range filas {
		res[f.ProductoID] = append(res[f.ProductoID], Imagen{ID: f.ID, URL: f.Url, Orden: f.Orden})
	}
	return res, nil
}

func (s *Service) AgregarImagen(ctx context.Context, actor auth.Sesion, productoID int64, r io.Reader) (Imagen, error) {
	p, err := s.Obtener(ctx, actor, productoID)
	if err != nil {
		return Imagen{}, err
	}
	if actor.Rol != db.RolUsuarioProveedor {
		return Imagen{}, ErrSoloProveedores
	}
	n, err := s.q.ContarProductoImagenes(ctx, p.ID)
	if err != nil {
		return Imagen{}, err
	}
	if n >= maxImagenes {
		return Imagen{}, validacion.Nuevo("foto", "Puedes subir hasta 8 fotos por producto")
	}
	nombre, err := s.arch.Guardar(r)
	if err != nil {
		return Imagen{}, errorDeArchivo(err)
	}
	orden, err := s.q.MaxOrdenProductoImagen(ctx, p.ID)
	if err != nil {
		_ = s.arch.Borrar(nombre)
		return Imagen{}, err
	}
	fila, err := s.q.CrearProductoImagen(ctx, db.CrearProductoImagenParams{
		ProductoID: p.ID, Url: s.arch.URL(nombre), Orden: orden + 1,
	})
	if err != nil {
		_ = s.arch.Borrar(nombre)
		return Imagen{}, err
	}
	return Imagen{ID: fila.ID, URL: fila.Url, Orden: fila.Orden}, nil
}

func (s *Service) QuitarImagen(ctx context.Context, actor auth.Sesion, productoID, imagenID int64) error {
	p, err := s.Obtener(ctx, actor, productoID)
	if err != nil {
		return err
	}
	if actor.Rol != db.RolUsuarioProveedor {
		return ErrSoloProveedores
	}
	fila, err := s.q.ObtenerProductoImagen(ctx, imagenID)
	if database.NoEncontrado(err) || fila.ProductoID != p.ID {
		return errNoEncontrado
	}
	if err != nil {
		return err
	}
	if err := s.q.BorrarProductoImagen(ctx, imagenID); err != nil {
		return err
	}
	return s.arch.Borrar(s.arch.NombreDeURL(fila.Url))
}

func errorDeArchivo(err error) error {
	if errors.Is(err, archivos.ErrMuyGrande) {
		return validacion.Nuevo("foto", "La foto pesa más de 5 MB")
	}
	if errors.Is(err, archivos.ErrTipo) {
		return validacion.Nuevo("foto", "Sube una foto JPEG, PNG o WebP")
	}
	if strings.TrimSpace(err.Error()) == "" {
		return err
	}
	return err
}
