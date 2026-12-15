package usuarios

import (
	"context"
	"errors"
	"time"

	"github.com/sebasBetancourt/marketplace/api/internal/auditoria"
	"github.com/sebasBetancourt/marketplace/api/internal/auth"
	"github.com/sebasBetancourt/marketplace/api/internal/db"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/database"
	"github.com/sebasBetancourt/marketplace/api/internal/platform/validacion"
)

const maxNombrePerfil = 60

var ErrSoloEquipo = errors.New("los perfiles y las sucursales se asignan solo a usuarios del equipo")

// Perfil de permisos que el dueño asigna a su equipo.
type Perfil struct {
	ID            int64          `json:"id"`
	Nombre        string         `json:"nombre"`
	Permisos      []auth.Permiso `json:"permisos"`
	Usuarios      int64          `json:"usuarios"` // cuántos lo usan
	CreadoEn      time.Time      `json:"creado_en"`
	ActualizadoEn time.Time      `json:"actualizado_en"`
}

// cuenta: los perfiles son de la cuenta del dueño. El superadmin no los
// administra (no pertenece a ninguna cuenta).
func cuenta(actor auth.Sesion) (int64, error) {
	if actor.Rol != db.RolUsuarioProveedor || actor.ProveedorID == nil {
		return 0, auth.ErrNoEncontrado
	}
	return *actor.ProveedorID, nil
}

func perfilDesde(id int64, nombre string, permisos []string, usuarios int64, creado, actualizado time.Time) Perfil {
	p := Perfil{ID: id, Nombre: nombre, Usuarios: usuarios, CreadoEn: creado, ActualizadoEn: actualizado, Permisos: []auth.Permiso{}}
	for _, x := range permisos {
		p.Permisos = append(p.Permisos, auth.Permiso(x))
	}
	return p
}

func (s *Service) ListarPerfiles(ctx context.Context, actor auth.Sesion) ([]Perfil, error) {
	prov, err := cuenta(actor)
	if err != nil {
		return nil, err
	}
	filas, err := s.q.ListarPerfiles(ctx, prov)
	if err != nil {
		return nil, err
	}
	res := make([]Perfil, len(filas))
	for i, f := range filas {
		res[i] = perfilDesde(f.ID, f.Nombre, f.Permisos, f.Usuarios, f.CreadoEn.Time, f.ActualizadoEn.Time)
	}
	return res, nil
}

func (s *Service) ObtenerPerfil(ctx context.Context, actor auth.Sesion, id int64) (Perfil, error) {
	prov, err := cuenta(actor)
	if err != nil {
		return Perfil{}, err
	}
	f, err := s.q.ObtenerPerfil(ctx, db.ObtenerPerfilParams{ID: id, ProveedorID: prov})
	if database.NoEncontrado(err) {
		return Perfil{}, auth.ErrNoEncontrado
	}
	if err != nil {
		return Perfil{}, err
	}
	return perfilDesde(f.ID, f.Nombre, f.Permisos, f.Usuarios, f.CreadoEn.Time, f.ActualizadoEn.Time), nil
}

func validarPerfil(nombre string, permisos []auth.Permiso) (string, []string, error) {
	nombre, err := validacion.Texto("nombre", nombre, maxNombrePerfil, true)
	if err != nil {
		return "", nil, err
	}
	ps, malo := auth.NormalizarPerfil(permisos)
	if malo != nil {
		return "", nil, validacion.Nuevof("permisos", "El permiso %q no se puede asignar a un perfil", *malo)
	}
	texto := make([]string, len(ps))
	for i, p := range ps {
		texto[i] = string(p)
	}
	return nombre, texto, nil
}

func (s *Service) CrearPerfil(ctx context.Context, actor auth.Sesion, nombre string, permisos []auth.Permiso, m auth.Meta) (Perfil, error) {
	prov, err := cuenta(actor)
	if err != nil {
		return Perfil{}, err
	}
	nombre, ps, err := validarPerfil(nombre, permisos)
	if err != nil {
		return Perfil{}, err
	}
	var id int64
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		if id, err = q.CrearPerfil(ctx, db.CrearPerfilParams{ProveedorID: prov, Nombre: nombre, Permisos: ps}); err != nil {
			return errorPerfil(err)
		}
		s.audit.RegistrarCon(ctx, q, eventoPerfil(actor, prov, id, auditoria.PerfilCreado, m, ps))
		return nil
	})
	if err != nil {
		return Perfil{}, err
	}
	return s.ObtenerPerfil(ctx, actor, id)
}

func (s *Service) EditarPerfil(ctx context.Context, actor auth.Sesion, id int64, nombre string, permisos []auth.Permiso, m auth.Meta) (Perfil, error) {
	prov, err := cuenta(actor)
	if err != nil {
		return Perfil{}, err
	}
	nombre, ps, err := validarPerfil(nombre, permisos)
	if err != nil {
		return Perfil{}, err
	}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		n, err := q.ActualizarPerfil(ctx, db.ActualizarPerfilParams{ID: id, ProveedorID: prov, Nombre: nombre, Permisos: ps})
		if err != nil {
			return errorPerfil(err)
		}
		if n == 0 {
			return auth.ErrNoEncontrado
		}
		s.audit.RegistrarCon(ctx, q, eventoPerfil(actor, prov, id, auditoria.PerfilEditado, m, ps))
		return nil
	})
	if err != nil {
		return Perfil{}, err
	}
	return s.ObtenerPerfil(ctx, actor, id)
}

// AsignarPermisos fija el perfil (nil = permisos fijos del rol) y las
// sucursales (vacío = todas) de un miembro del equipo de la propia cuenta.
// Aplica desde la siguiente petición del usuario.
func (s *Service) AsignarPermisos(ctx context.Context, actor auth.Sesion, id int64, perfilID *int64, sucursales []int64, m auth.Meta) (Usuario, error) {
	prov, err := cuenta(actor)
	if err != nil {
		return Usuario{}, err
	}
	u, err := s.Obtener(ctx, actor, id)
	if err != nil {
		return Usuario{}, err
	}
	if u.Rol != db.RolUsuarioOperadorPedidos {
		return Usuario{}, validacion.Nuevo("rol", ErrSoloEquipo.Error())
	}
	if perfilID != nil {
		if _, err := s.ObtenerPerfil(ctx, actor, *perfilID); err != nil {
			return Usuario{}, validacion.Nuevo("perfil_id", "El perfil no existe")
		}
	}
	sucursales = sinRepetidos(sucursales)
	if len(sucursales) > 0 {
		n, err := s.q.ContarSucursalesDeProveedor(ctx, db.ContarSucursalesDeProveedorParams{ProveedorID: prov, Ids: sucursales})
		if err != nil {
			return Usuario{}, err
		}
		if int(n) != len(sucursales) {
			return Usuario{}, validacion.Nuevo("sucursal_ids", "Alguna sucursal no existe")
		}
	}
	err = database.EnTx(ctx, s.pool, func(q *db.Queries) error {
		if err := q.AsignarPerfilUsuario(ctx, db.AsignarPerfilUsuarioParams{ID: u.ID, PerfilID: pgInt8(perfilID)}); err != nil {
			return err
		}
		if err := q.QuitarSucursalesUsuario(ctx, u.ID); err != nil {
			return err
		}
		if len(sucursales) > 0 {
			if err := q.AgregarSucursalesUsuario(ctx, db.AgregarSucursalesUsuarioParams{UsuarioID: u.ID, SucursalIds: sucursales}); err != nil {
				return err
			}
		}
		s.registrarCon(ctx, q, actor, u, auditoria.UsuarioPermisos, m, map[string]any{"perfil_id": perfilID, "sucursales": sucursales})
		return nil
	})
	if err != nil {
		return Usuario{}, err
	}
	return s.Obtener(ctx, actor, id)
}

func eventoPerfil(actor auth.Sesion, prov, id int64, accion string, m auth.Meta, permisos []string) auditoria.Evento {
	return auditoria.Evento{
		UsuarioID: &actor.UsuarioID, ProveedorID: &prov, Accion: accion, Entidad: "perfil", EntidadID: &id,
		IP: m.IP, UserAgent: m.UserAgent, Datos: map[string]any{"permisos": permisos},
	}
}

// errorPerfil traduce el nombre repetido a un error de validación.
func errorPerfil(err error) error {
	if _, ok := database.ViolacionUnica(err); ok {
		return validacion.Nuevo("nombre", "Ya tienes un perfil con ese nombre")
	}
	return err
}

func sinRepetidos(ids []int64) []int64 {
	vistos := map[int64]bool{}
	res := []int64{}
	for _, id := range ids {
		if id > 0 && !vistos[id] {
			vistos[id] = true
			res = append(res, id)
		}
	}
	return res
}

func mismoID(a, b *int64) bool {
	return (a == nil && b == nil) || (a != nil && b != nil && *a == *b)
}
