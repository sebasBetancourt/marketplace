import { createBrowserRouter } from 'react-router'
import { AppLayout } from '@/app/AppLayout'
import { CambiarPasswordPage } from '@/features/auth/CambiarPasswordPage'
import { LoginPage } from '@/features/auth/LoginPage'
import { RequiereSesion } from '@/features/auth/RequiereSesion'
import { CategoriasPage } from '@/features/categorias/CategoriasPage'
import { BonosPage } from '@/features/bonos/BonosPage'
import { ReglaBonoPage } from '@/features/bonos/ReglaBonoPage'
import { ReporteBonosPage } from '@/features/bonos/ReporteBonosPage'
import { ClientePage } from '@/features/clientes/ClientePage'
import { ClientesPage } from '@/features/clientes/ClientesPage'
import { CarteraPage } from '@/features/cartera/CarteraPage'
import { CuentasBancariasPage } from '@/features/cartera/CuentasBancariasPage'
import { EstadoCuentaPage } from '@/features/cartera/EstadoCuentaPage'
import { InteresesPage } from '@/features/mora/InteresesPage'
import { UsuraPage } from '@/features/mora/UsuraPage'
import { ImportarCarteraPage } from '@/features/cartera/ImportarCarteraPage'
import { PagoFinalPage } from '@/features/cartera/PagoFinalPage'
import { ReciboPage } from '@/features/cartera/ReciboPage'
import { CajaPage } from '@/features/caja/CajaPage'
import { EgresoPage, NuevoEgresoPage } from '@/features/caja/EgresoPage'
import { EgresosPage } from '@/features/caja/EgresosPage'
import { MovimientosPage as MovimientosCajaPage } from '@/features/caja/MovimientosPage'
import { TurnoPage } from '@/features/caja/TurnoPage'
import { DespachosPage } from '@/features/despachos/DespachosPage'
import { MostradorPage } from '@/features/mostrador/MostradorPage'
import { DocumentoPage } from '@/features/facturacion/DocumentoPage'
import { FacturacionPage } from '@/features/facturacion/FacturacionPage'
import { IntegracionesPage } from '@/features/facturacion/IntegracionesPage'
import { NuevaFacturaPage } from '@/features/facturacion/NuevaFacturaPage'
import { CompraPage } from '@/features/compras/CompraPage'
import { ComprasPage } from '@/features/compras/ComprasPage'
import { NuevaCompraPage } from '@/features/compras/NuevaCompraPage'
import { TerceroPage } from '@/features/compras/TerceroPage'
import { InformePage } from '@/features/informes/InformePage'
import { InformesPage } from '@/features/informes/InformesPage'
import { VendedoresPage } from '@/features/vendedores/VendedoresPage'
import { VentaPage } from '@/features/mostrador/VentaPage'
import { VentasPage } from '@/features/mostrador/VentasPage'
import { GuiaPage } from '@/features/despachos/GuiaPage'
import { ImportarClientesPage } from '@/features/clientes/ImportarClientesPage'
import { NuevoClientePage } from '@/features/clientes/NuevoClientePage'
import { SeguridadPage } from '@/features/cuenta/SeguridadPage'
import { DashboardPage } from '@/features/dashboard/DashboardPage'
import { PedidosPage } from '@/features/pedidos/PedidosPage'
import { SubpedidoPage } from '@/features/pedidos/SubpedidoPage'
import { ImportarProductosPage } from '@/features/productos/ImportarProductosPage'
import { ProductoPage } from '@/features/productos/ProductoPage'
import { ProductosPage } from '@/features/productos/ProductosPage'
import { MiDistribuidoraPage } from '@/features/proveedores/MiDistribuidoraPage'
import { ProveedoresPage } from '@/features/proveedores/ProveedoresPage'
import { ProveedorPage } from '@/features/proveedores/ProveedorPage'
import { ImportarStockPage } from '@/features/stock/ImportarStockPage'
import { MovimientosPage } from '@/features/stock/MovimientosPage'
import { StockPage } from '@/features/stock/StockPage'
import { PerfilesPage } from '@/features/perfiles/PerfilesPage'
import { PerfilPage } from '@/features/perfiles/PerfilPage'
import { SucursalesPage } from '@/features/sucursales/SucursalesPage'
import { SucursalPage } from '@/features/sucursales/SucursalPage'
import { NuevoUsuarioPage } from '@/features/usuarios/NuevoUsuarioPage'
import { UsuarioPage } from '@/features/usuarios/UsuarioPage'
import { UsuariosPage } from '@/features/usuarios/UsuariosPage'

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  // Fuera de RequiereSesion porque es justo a donde se manda a quien debe cambiarla.
  { path: '/cambiar-password', element: <CambiarPasswordPage /> },
  {
    element: <RequiereSesion />,
    children: [
      {
        path: '/',
        element: <AppLayout />,
        children: [
          { index: true, element: <DashboardPage /> },
          { path: 'pedidos', element: <PedidosPage /> },
          { path: 'pedidos/:id', element: <SubpedidoPage /> },
          { path: 'productos', element: <ProductosPage /> },
          { path: 'productos/importar', element: <ImportarProductosPage /> },
          { path: 'productos/:id', element: <ProductoPage /> },
          { path: 'stock', element: <StockPage /> },
          { path: 'stock/movimientos', element: <MovimientosPage /> },
          { path: 'stock/importar', element: <ImportarStockPage /> },
          { path: 'bonos', element: <BonosPage /> },
          { path: 'bonos/reporte', element: <ReporteBonosPage /> },
          { path: 'bonos/:id', element: <ReglaBonoPage /> },
          { path: 'clientes', element: <ClientesPage /> },
          { path: 'clientes/nuevo', element: <NuevoClientePage /> },
          { path: 'clientes/importar', element: <ImportarClientesPage /> },
          { path: 'clientes/:id', element: <ClientePage /> },
          { path: 'despachos', element: <DespachosPage /> },
          { path: 'mostrador', element: <MostradorPage /> },
          { path: 'mostrador/ventas', element: <VentasPage /> },
          { path: 'mostrador/ventas/:id', element: <VentaPage /> },
          { path: 'caja', element: <CajaPage /> },
          { path: 'facturacion', element: <FacturacionPage /> },
          { path: 'facturacion/nueva', element: <NuevaFacturaPage /> },
          { path: 'facturacion/:id', element: <DocumentoPage /> },
          { path: 'integraciones', element: <IntegracionesPage /> },
          { path: 'compras', element: <ComprasPage /> },
          { path: 'compras/nueva', element: <NuevaCompraPage /> },
          { path: 'compras/terceros/:id', element: <TerceroPage /> },
          { path: 'compras/:id', element: <CompraPage /> },
          { path: 'informes', element: <InformesPage /> },
          { path: 'informes/:clave', element: <InformePage /> },
          { path: 'vendedores', element: <VendedoresPage /> },
          { path: 'caja/movimientos', element: <MovimientosCajaPage /> },
          { path: 'caja/turnos/:id', element: <TurnoPage /> },
          { path: 'caja/egresos', element: <EgresosPage /> },
          { path: 'caja/egresos/nuevo', element: <NuevoEgresoPage /> },
          { path: 'caja/egresos/:id', element: <EgresoPage /> },
          { path: 'guias/:id', element: <GuiaPage /> },
          { path: 'cartera', element: <CarteraPage /> },
          { path: 'cartera/clientes/:id', element: <EstadoCuentaPage /> },
          { path: 'cartera/recibos/:id', element: <ReciboPage /> },
          { path: 'cartera/cuentas/:id/pago-final', element: <PagoFinalPage /> },
          { path: 'cartera/cuentas-bancarias', element: <CuentasBancariasPage /> },
          { path: 'cartera/importar', element: <ImportarCarteraPage /> },
          { path: 'cartera/intereses', element: <InteresesPage /> },
          { path: 'usura', element: <UsuraPage /> },
          { path: 'categorias', element: <CategoriasPage /> },
          { path: 'proveedores', element: <ProveedoresPage /> },
          { path: 'proveedores/:id', element: <ProveedorPage /> },
          { path: 'mi-distribuidora', element: <MiDistribuidoraPage /> },
          { path: 'perfiles', element: <PerfilesPage /> },
          { path: 'perfiles/:id', element: <PerfilPage /> },
          { path: 'sucursales', element: <SucursalesPage /> },
          { path: 'sucursales/:id', element: <SucursalPage /> },
          { path: 'usuarios', element: <UsuariosPage /> },
          { path: 'usuarios/nuevo', element: <NuevoUsuarioPage /> },
          { path: 'usuarios/:id', element: <UsuarioPage /> },
          { path: 'seguridad', element: <SeguridadPage /> },
        ],
      },
    ],
  },
])
