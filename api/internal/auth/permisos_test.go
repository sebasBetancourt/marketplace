package auth

import (
	"errors"
	"slices"
	"testing"

	"github.com/sebasBetancourt/marketplace/api/internal/db"
)

func ptr(v int64) *int64 { return &v }

func TestPuedeConPerfil(t *testing.T) {
	equipo := Sesion{Rol: db.RolUsuarioOperadorPedidos, ProveedorID: ptr(1), TienePerfil: true,
		PermisosPerfil: []Permiso{PermStockVer}}
	if !equipo.Puede(PermStockVer) || equipo.Puede(PermStockAjustar) || equipo.Puede(PermPedidosVer) {
		t.Fatal("el perfil debe reemplazar los permisos del rol")
	}
	sinPerfil := Sesion{Rol: db.RolUsuarioOperadorPedidos, ProveedorID: ptr(1)}
	if !sinPerfil.Puede(PermPedidosGestionar) {
		t.Fatal("sin perfil, el operador conserva los permisos de hoy")
	}
	// El perfil no aplica al dueño ni al operador de plataforma.
	dueno := Sesion{Rol: db.RolUsuarioProveedor, ProveedorID: ptr(1), TienePerfil: true}
	if !dueno.Puede(PermSucursalesAdministrar) {
		t.Fatal("el dueño siempre tiene todo")
	}
	plataforma := Sesion{Rol: db.RolUsuarioOperadorPedidos, TienePerfil: true}
	if !plataforma.Puede(PermPedidosVer) {
		t.Fatal("el operador de plataforma no usa perfil")
	}
}

func TestSucursalesVisibles(t *testing.T) {
	equipo := Sesion{Rol: db.RolUsuarioOperadorPedidos, ProveedorID: ptr(1), Sucursales: []int64{2, 3}}
	if v, _ := equipo.SucursalesVisibles(nil); !slices.Equal(v, []int64{2, 3}) {
		t.Fatalf("sin pedir: %v", v)
	}
	if v, err := equipo.SucursalesVisibles(ptr(3)); err != nil || !slices.Equal(v, []int64{3}) {
		t.Fatalf("pedida permitida: %v %v", v, err)
	}
	if _, err := equipo.SucursalesVisibles(ptr(9)); !errors.Is(err, ErrNoEncontrado) {
		t.Fatal("pedir una sucursal ajena debe dar no encontrado")
	}
	todas := Sesion{Rol: db.RolUsuarioOperadorPedidos, ProveedorID: ptr(1)}
	if v, _ := todas.SucursalesVisibles(nil); v != nil {
		t.Fatal("sin sucursales asignadas ve todas")
	}
	dueno := Sesion{Rol: db.RolUsuarioProveedor, ProveedorID: ptr(1), Sucursales: []int64{2}}
	if v, _ := dueno.SucursalesVisibles(nil); v != nil {
		t.Fatal("el dueño ve todas aunque tenga filas")
	}
	if v, _ := dueno.SucursalesVisibles(ptr(9)); !slices.Equal(v, []int64{9}) {
		t.Fatal("el dueño puede pedir cualquiera de su cuenta")
	}
}

func TestNormalizarPerfil(t *testing.T) {
	ps, malo := NormalizarPerfil([]Permiso{PermStockAjustar, PermPedidosVer, PermStockAjustar})
	if malo != nil || !slices.Equal(ps, []Permiso{PermPedidosVer, PermStockVer, PermStockAjustar}) {
		t.Fatalf("normalizado: %v %v", ps, malo)
	}
	if _, malo := NormalizarPerfil([]Permiso{PermUsuariosAdministrar}); malo == nil || *malo != PermUsuariosAdministrar {
		t.Fatal("usuarios:administrar no es asignable")
	}
}
