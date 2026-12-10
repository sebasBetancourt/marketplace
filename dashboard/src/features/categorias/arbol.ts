import type { Categoria } from '@/features/categorias/api'

export type NodoCategoria = {
  categoria: Categoria
  nivel: 0 | 1
  // "Herramientas manuales › Martillos"
  ruta: string
}

// Ordena como árbol: cada categoría principal (alfabética) seguida de sus
// subcategorías (alfabéticas). Las subcategorías cuyo padre no está en la
// lista (por ejemplo, padre inactivo) quedan al final.
export function ordenarArbol(categorias: Categoria[]): NodoCategoria[] {
  const porNombre = (a: Categoria, b: Categoria) => a.nombre.localeCompare(b.nombre, 'es')
  const principales = categorias.filter((c) => c.padre_id === null).sort(porNombre)
  const ids = new Set(principales.map((c) => c.id))
  const res: NodoCategoria[] = []
  for (const p of principales) {
    res.push({ categoria: p, nivel: 0, ruta: p.nombre })
    for (const h of categorias.filter((c) => c.padre_id === p.id).sort(porNombre)) {
      res.push({ categoria: h, nivel: 1, ruta: `${p.nombre} › ${h.nombre}` })
    }
  }
  for (const h of categorias.filter((c) => c.padre_id !== null && !ids.has(c.padre_id)).sort(porNombre)) {
    res.push({ categoria: h, nivel: 1, ruta: h.nombre })
  }
  return res
}
