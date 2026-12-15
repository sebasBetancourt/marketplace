import { useMemo, useState, type ReactNode } from 'react'
import { useUsuario } from '@/features/auth/contexto'
import { useSucursales } from '@/features/sucursales/api'
import { claveGuardada, SucursalContexto } from '@/features/sucursales/contexto'

function leer(clave: string): number | null {
  try {
    const v = Number(localStorage.getItem(clave))
    return Number.isInteger(v) && v > 0 ? v : null
  } catch {
    return null
  }
}

// Sucursal elegida en el selector del panel. Se recuerda por usuario en este
// navegador. Si la guardada ya no está permitida (o se desactivó), vuelve a "Todas".
export function SucursalProvider({ children }: { children: ReactNode }) {
  const usuario = useUsuario()
  const deCuenta = usuario.proveedor_id !== null
  const consulta = useSucursales(deCuenta)
  const clave = claveGuardada(usuario.id)
  const [elegida, setElegida] = useState<number | null>(() => leer(clave))

  const valor = useMemo(() => {
    const sucursales = consulta.data ?? []
    // Con una sola sucursal visible no hay nada que elegir: es esa.
    const unica = sucursales.length === 1 ? sucursales[0] : null
    const actual = unica ?? sucursales.find((s) => s.id === elegida) ?? null
    return {
      sucursales,
      actual,
      parametro: actual?.id,
      elegir: (id: number | null) => {
        setElegida(id)
        try {
          if (id === null) localStorage.removeItem(clave)
          else localStorage.setItem(clave, String(id))
        } catch {
          // Sin almacenamiento (modo privado): se elige solo para esta visita.
        }
      },
    }
  }, [consulta.data, elegida, clave])

  return <SucursalContexto.Provider value={valor}>{children}</SucursalContexto.Provider>
}
