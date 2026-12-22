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

	PermProductosVer      Permiso = "productos:ver"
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
	PermSucursalesAdministrar   Permiso = "sucursales:administrar"   // crear, editar y desactivar sucursales (solo el dueño)
	PermProveedoresAdministrar  Permiso = "proveedores:administrar"
	PermCategoriasAdministrar   Permiso = "categorias:administrar"
	PermUsuariosAdministrar     Permiso = "usuarios:administrar" // superadmin: todos; proveedor: su equipo
	PermAuditoriaVer            Permiso = "auditoria:ver"

	PermCarteraVer       Permiso = "cartera:ver"       // cuentas por cobrar, estados de cuenta y recibos
	PermCarteraGestionar Permiso = "cartera:gestionar" // registrar y anular pagos, saldo a favor (solo la distribuidora)

	PermDespachosVer       Permiso = "despachos:ver"       // lista de despachos y guías
	PermDespachosGestionar Permiso = "despachos:gestionar" // generar, anular y compartir guías

	PermMostradorVer    Permiso = "mostrador:ver"    // ventas de mostrador y mini recibos
	PermMostradorVender Permiso = "mostrador:vender" // vender, anular, devolver, abrir y cerrar la caja, registrar egresos
	PermCajaVer         Permiso = "caja:ver"         // turnos, movimientos, saldos y soportes
	PermCajaGestionar   Permiso = "caja:gestionar"   // otros ingresos, traslados, categorías, saldos iniciales y anulaciones

	PermFacturacionVer       Permiso = "facturacion:ver"       // facturas y notas, PDF y XML
	PermFacturacionGestionar Permiso = "facturacion:gestionar" // emitir, reintentar y notas crédito y débito

	PermComprasVer       Permiso = "compras:ver"       // compras, terceros y documentos soporte
	PermComprasGestionar Permiso = "compras:gestionar" // registrar y anular compras, terceros, notas de ajuste
	PermInformesVer      Permiso = "informes:ver"      // ver los informes (cada uno pide además el módulo de sus datos)
	PermInformesExportar Permiso = "informes:exportar" // descargarlos en CSV
)

var permisosPorRol = map[db.RolUsuario][]Permiso{
	db.RolUsuarioSuperadmin: {
		PermPedidosVer, PermPedidosGestionar,
		PermProductosVer, PermProductosEditar, PermProductosBloquear, PermStockVer, PermBonosVer,
		PermClientesVer, PermClientesAdministrar, PermProveedoresAdministrar, PermCategoriasAdministrar,
		PermUsuariosAdministrar, PermAuditoriaVer, PermCarteraVer, PermDespachosVer,
	},
	db.RolUsuarioProveedor: {
		PermPedidosVer, PermPedidosGestionar,
		PermProductosVer, PermProductosEditar, PermStockAjustar, PermStockVer, PermBonosVer, PermBonosAdministrar,
		PermClientesVer, PermClientesAdministrar, PermUsuariosAdministrar,
		PermDistribuidoraConfigurar, PermSucursalesAdministrar, PermCarteraVer, PermCarteraGestionar,
		PermDespachosVer, PermDespachosGestionar, PermMostradorVer, PermMostradorVender, PermCajaVer, PermCajaGestionar,
		PermFacturacionVer, PermFacturacionGestionar, PermComprasVer, PermComprasGestionar, PermInformesVer, PermInformesExportar,
	},
	db.RolUsuarioOperadorPedidos: {
		PermPedidosVer, PermPedidosGestionar, PermStockVer, PermBonosVer, PermDespachosVer, PermDespachosGestionar,
	},
	db.RolUsuarioCliente: {
		PermCarritoUsar, PermPedidosCrear,
	},
}

// Módulo de permisos que el dueño puede asignar a su equipo con un perfil.
// "Gestionar" incluye "ver". Debe coincidir con el CHECK de perfiles_permiso
// (migraciones 00009, 00012, 00013, 00014, 00015 y 00016); cada fase que agregue módulos amplía ambos.
type Modulo struct {
	Clave     string  `json:"clave"`
	Nombre    string  `json:"nombre"`
	Grupo     string  `json:"grupo"`
	Ver       Permiso `json:"ver"`
	Gestionar Permiso `json:"gestionar"`
}

// Grupos de módulos, por lo que hace cada uno (el panel arma el menú y los
// perfiles con ellos; docs/contabilidad.md, sección 2). Un módulo nuevo entra
// en uno de estos:
//   - ventas: pedidos, despachos, clientes, bonos y mostrador.
//   - inventario: catálogo y stock.
//   - finanzas: cartera, caja, facturación, compras e informes.
//
// La administración (usuarios, perfiles, sucursales y la distribuidora) no va
// en perfiles: es solo del dueño.
const (
	GrupoVentas     = "ventas"
	GrupoInventario = "inventario"
	GrupoFinanzas   = "finanzas"
)

var Modulos = []Modulo{
	{"pedidos", "Pedidos", GrupoVentas, PermPedidosVer, PermPedidosGestionar},
	{"despachos", "Despachos", GrupoVentas, PermDespachosVer, PermDespachosGestionar},
	{"clientes", "Clientes", GrupoVentas, PermClientesVer, PermClientesAdministrar},
	{"bonos", "Bonos", GrupoVentas, PermBonosVer, PermBonosAdministrar},
	{"mostrador", "Mostrador", GrupoVentas, PermMostradorVer, PermMostradorVender},
	{"catalogo", "Catálogo", GrupoInventario, PermProductosVer, PermProductosEditar},
	{"stock", "Stock", GrupoInventario, PermStockVer, PermStockAjustar},
	{"cartera", "Cartera", GrupoFinanzas, PermCarteraVer, PermCarteraGestionar},
	{"caja", "Caja", GrupoFinanzas, PermCajaVer, PermCajaGestionar},
	{"facturacion", "Facturación", GrupoFinanzas, PermFacturacionVer, PermFacturacionGestionar},
	{"compras", "Compras", GrupoFinanzas, PermComprasVer, PermComprasGestionar},
	{"informes", "Informes", GrupoFinanzas, PermInformesVer, PermInformesExportar},
}

// Asignable dice si un permiso puede ir en un perfil. Usuarios, configuración
// de la cuenta y sucursales quedan siempre en manos del dueño.
func Asignable(p Permiso) bool {
	for _, m := range Modulos {
		if p == m.Ver || p == m.Gestionar {
			return true
		}
	}
	return false
}

// NormalizarPerfil valida los permisos de un perfil, quita repetidos y agrega
// "ver" donde haya "gestionar". Devuelve el primer permiso no asignable, si hay.
func NormalizarPerfil(ps []Permiso) ([]Permiso, *Permiso) {
	set := map[Permiso]bool{}
	for _, p := range ps {
		if !Asignable(p) {
			return nil, &p
		}
		set[p] = true
	}
	var res []Permiso
	for _, m := range Modulos {
		if set[m.Gestionar] {
			set[m.Ver] = true
		}
		for _, p := range []Permiso{m.Ver, m.Gestionar} {
			if set[p] {
				res = append(res, p)
			}
		}
	}
	return res, nil
}

func Puede(rol db.RolUsuario, p Permiso) bool {
	return slices.Contains(permisosPorRol[rol], p)
}

func PermisosDe(rol db.RolUsuario) []Permiso {
	return slices.Clone(permisosPorRol[rol])
}
