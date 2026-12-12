package auth

import (
	"slices"

	"github.com/sebasBetancourt/marketplace/api/internal/db"
)

// Permiso es una acción sobre un recurso. El rol define qué permisos tiene una
// sesión; la distribuidora sobre la que aplica sale siempre de la sesión
// (Sesion.ProveedorID), nunca de la URL ni del body.
type Permiso string

const (
	PermPedidosVer       Permiso = "pedidos:ver"
	PermPedidosGestionar Permiso = "pedidos:gestionar" // cambiar estado, precio acordado
	PermPedidosCrear     Permiso = "pedidos:crear"     // enviar un pedido desde la tienda

	PermProductosEditar   Permiso = "productos:editar"
	PermProductosBloquear Permiso = "productos:bloquear" // solo la plataforma
	PermStockAjustar      Permiso = "stock:ajustar"      // registrar movimientos (distribuidora)
	PermStockVer          Permiso = "stock:ver"          // consultar inventario (superadmin y operador)

	PermCarritoUsar Permiso = "carrito:usar"

	PermBonosVer         Permiso = "bonos:ver"         // consultar reglas de bono
	PermBonosAdministrar Permiso = "bonos:administrar" // crear y editar reglas (solo la distribuidora)

	PermClientesVer             Permiso = "clientes:ver"
	PermClientesAdministrar     Permiso = "clientes:administrar"     // registrar ferreterías a mano
	PermDistribuidoraConfigurar Permiso = "distribuidora:configurar" // "Mi distribuidora": datos y visibilidad
	PermProveedoresAdministrar  Permiso = "proveedores:administrar"
	PermCategoriasAdministrar   Permiso = "categorias:administrar"
	PermUsuariosAdministrar     Permiso = "usuarios:administrar" // superadmin: todos; proveedor: su equipo
	PermAuditoriaVer            Permiso = "auditoria:ver"
)

var permisosPorRol = map[db.RolUsuario][]Permiso{
	db.RolUsuarioSuperadmin: {
		PermPedidosVer, PermPedidosGestionar,
		PermProductosEditar, PermProductosBloquear, PermStockVer, PermBonosVer,
		PermClientesVer, PermClientesAdministrar, PermProveedoresAdministrar, PermCategoriasAdministrar,
		PermUsuariosAdministrar, PermAuditoriaVer,
	},
	db.RolUsuarioProveedor: {
		PermPedidosVer, PermPedidosGestionar,
		PermProductosEditar, PermStockAjustar, PermStockVer, PermBonosVer, PermBonosAdministrar,
		PermClientesVer, PermClientesAdministrar, PermUsuariosAdministrar,
		PermDistribuidoraConfigurar,
	},
	db.RolUsuarioOperadorPedidos: {
		PermPedidosVer, PermPedidosGestionar, PermStockVer, PermBonosVer,
	},
	db.RolUsuarioCliente: {
		PermCarritoUsar, PermPedidosCrear,
	},
}

func Puede(rol db.RolUsuario, p Permiso) bool {
	return slices.Contains(permisosPorRol[rol], p)
}

func PermisosDe(rol db.RolUsuario) []Permiso {
	return slices.Clone(permisosPorRol[rol])
}
