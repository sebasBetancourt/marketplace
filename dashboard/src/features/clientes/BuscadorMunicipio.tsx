import { useEffect, useId, useState } from 'react'
import { useMunicipios, type Municipio } from '@/features/clientes/api'

type Props = {
  valor: Municipio | null
  onCambiar: (m: Municipio | null) => void
  error?: string
}

// Buscador de municipios (DIVIPOLA): se escribe el nombre, se elige de la lista.
// El código DANE es lo que se guarda.
export function BuscadorMunicipio({ valor, onCambiar, error }: Props) {
  const id = useId()
  const [texto, setTexto] = useState(valor ? etiqueta(valor) : '')
  const [buscado, setBuscado] = useState('')
  const [abierto, setAbierto] = useState(false)
  const [activo, setActivo] = useState(0)
  // Solo se busca lo que la persona escribe, no el municipio ya elegido.
  const [escribiendo, setEscribiendo] = useState(false)

  // Espera a que termine de escribir para consultar.
  useEffect(() => {
    if (!escribiendo) return
    const t = setTimeout(() => setBuscado(texto), 250)
    return () => clearTimeout(t)
  }, [texto, escribiendo])

  const consulta = useMunicipios(abierto && escribiendo ? buscado : '')
  const opciones = consulta.data?.items ?? []

  function elegir(m: Municipio) {
    onCambiar(m)
    setTexto(etiqueta(m))
    setAbierto(false)
    setEscribiendo(false)
    setBuscado('')
  }

  return (
    <div className="relative flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-zinc-800">
        Municipio
      </label>
      <input
        id={id}
        role="combobox"
        aria-expanded={abierto && opciones.length > 0}
        aria-controls={`${id}-lista`}
        aria-activedescendant={abierto && opciones[activo] ? `${id}-${opciones[activo].codigo}` : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-detalle`}
        autoComplete="off"
        value={texto}
        placeholder="Escribe el municipio"
        onChange={(e) => {
          setTexto(e.target.value)
          setEscribiendo(true)
          setAbierto(true)
          setActivo(0)
          if (valor) onCambiar(null)
        }}
        onFocus={() => setAbierto(true)}
        onBlur={() => setTimeout(() => setAbierto(false), 150)}
        onKeyDown={(e) => {
          if (!abierto || opciones.length === 0) return
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActivo((a) => Math.min(a + 1, opciones.length - 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActivo((a) => Math.max(a - 1, 0))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            elegir(opciones[activo])
          } else if (e.key === 'Escape') {
            setAbierto(false)
          }
        }}
        className={`rounded-md border bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-marca/50 ${
          error ? 'border-red-500' : 'border-zinc-300 focus:border-marca-texto'
        }`}
      />
      {abierto && opciones.length > 0 && (
        <ul
          id={`${id}-lista`}
          role="listbox"
          className="absolute top-full z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-zinc-200 bg-white py-1 text-sm shadow-lg"
        >
          {opciones.map((m, i) => (
            <li
              key={m.codigo}
              id={`${id}-${m.codigo}`}
              role="option"
              aria-selected={i === activo}
              onMouseDown={(e) => {
                e.preventDefault()
                elegir(m)
              }}
              onMouseEnter={() => setActivo(i)}
              className={`cursor-pointer px-3 py-1.5 ${i === activo ? 'bg-zinc-100' : ''}`}
            >
              {m.nombre} <span className="text-zinc-500">· {m.departamento}</span>
            </li>
          ))}
        </ul>
      )}
      <p id={`${id}-detalle`} className={`text-xs ${error ? 'text-red-600' : 'text-zinc-500'}`}>
        {error ??
          (abierto && escribiendo && buscado.trim().length >= 2 && !consulta.isFetching && consulta.data && opciones.length === 0
            ? `No encontramos “${buscado.trim()}”. Revisa cómo está escrito.`
            : valor
              ? `Código DANE ${valor.codigo}`
              : 'Elige el municipio de la lista.')}
      </p>
    </div>
  )
}

function etiqueta(m: Municipio) {
  return m.departamento ? `${m.nombre}, ${m.departamento}` : m.nombre
}
