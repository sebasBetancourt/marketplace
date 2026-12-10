import { createBrowserRouter } from 'react-router'
import { AppLayout } from '@/app/AppLayout'
import { CambiarPasswordPage } from '@/features/auth/CambiarPasswordPage'
import { LoginPage } from '@/features/auth/LoginPage'
import { RequiereSesion } from '@/features/auth/RequiereSesion'
import { CategoriasPage } from '@/features/categorias/CategoriasPage'
import { ClientesPage } from '@/features/clientes/ClientesPage'
import { SeguridadPage } from '@/features/cuenta/SeguridadPage'
import { DashboardPage } from '@/features/dashboard/DashboardPage'
import { PedidosPage } from '@/features/pedidos/PedidosPage'
import { SubpedidoPage } from '@/features/pedidos/SubpedidoPage'
import { ProductoPage } from '@/features/productos/ProductoPage'
import { ProductosPage } from '@/features/productos/ProductosPage'
import { ProveedoresPage } from '@/features/proveedores/ProveedoresPage'
import { StockPage } from '@/features/stock/StockPage'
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
          { path: 'productos/:id', element: <ProductoPage /> },
          { path: 'stock', element: <StockPage /> },
          { path: 'clientes', element: <ClientesPage /> },
          { path: 'categorias', element: <CategoriasPage /> },
          { path: 'proveedores', element: <ProveedoresPage /> },
          { path: 'usuarios', element: <UsuariosPage /> },
          { path: 'seguridad', element: <SeguridadPage /> },
        ],
      },
    ],
  },
])
