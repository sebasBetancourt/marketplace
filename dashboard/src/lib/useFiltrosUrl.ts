import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'

// Filtros de una lista guardados en la URL (para compartir el enlace y volver
// atrás sin perderlos). Cambiar un filtro vuelve a la página 1.
export function useFiltrosUrl() {
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const [texto, setTexto] = useState(q)

  // El buscador escribe en la URL 300 ms después de la última tecla.
  useEffect(() => {
    const t = setTimeout(() => {
      if (texto.trim() === q) return
      setParams(
        (p) => {
          if (texto.trim()) p.set('q', texto.trim())
          else p.delete('q')
          p.delete('pagina')
          return p
        },
        { replace: true },
      )
    }, 300)
    return () => clearTimeout(t)
  }, [texto, q, setParams])

  function poner(cambios: Record<string, string | undefined | null>) {
    setParams((p) => {
      for (const [k, v] of Object.entries(cambios)) {
        if (v) p.set(k, v)
        else p.delete(k)
      }
      if (!('pagina' in cambios)) p.delete('pagina')
      return p
    })
  }

  return {
    valor: (k: string) => params.get(k) ?? '',
    pagina: Math.max(1, Number(params.get('pagina')) || 1),
    q,
    texto,
    setTexto,
    poner,
    irAPagina: (n: number) => poner({ pagina: String(n) }),
    // Quita todo menos lo que se pida conservar (por ejemplo, la pestaña).
    limpiar: (conservar: string[] = []) => {
      setTexto('')
      setParams((p) => {
        const n = new URLSearchParams()
        for (const k of conservar) {
          const v = p.get(k)
          if (v) n.set(k, v)
        }
        return n
      })
    },
  }
}
