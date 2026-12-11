import { useRef } from 'react'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Tarjeta } from '@/components/Tarjeta'
import { useQuitarImagen, useSubirImagen, type Producto } from '@/features/productos/api'
import { urlArchivo } from '@/lib/urls'

export function FotosProducto({ producto, soloLectura }: { producto: Producto; soloLectura: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const subir = useSubirImagen(producto.id)
  const quitar = useQuitarImagen(producto.id)
  const fotos = producto.imagenes ?? []
  const lleno = fotos.length >= 8

  return (
    <Tarjeta className="flex flex-col gap-4 p-5">
      <h2 className="text-sm font-semibold">Fotos</h2>
      <p className="text-sm text-zinc-600">
        Hasta 8 fotos. Recorta el producto para que no se vean precios ni teléfonos del catálogo impreso.
      </p>
      {fotos.length > 0 && (
        <ul className="grid grid-cols-3 gap-2">
          {fotos.map((f) => (
            <li key={f.id} className="relative">
              <img
                src={urlArchivo(f.url)}
                alt=""
                className="aspect-square w-full rounded-md object-cover bg-zinc-50"
              />
              {!soloLectura && (
                <button
                  type="button"
                  className="absolute top-1 right-1 rounded bg-white/90 px-1.5 text-xs text-zinc-700 hover:bg-white"
                  onClick={() => quitar.mutate(f.id)}
                >
                  Quitar
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {(subir.isError || quitar.isError) && (
        <Alerta tipo="error">{(subir.error ?? quitar.error)?.message}</Alerta>
      )}
      {!soloLectura && (
        <>
          <input
            ref={input}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) subir.mutate(file)
            }}
          />
          <Boton
            type="button"
            variante="secundario"
            disabled={lleno}
            cargando={subir.isPending}
            onClick={() => input.current?.click()}
          >
            {lleno ? 'Ya hay 8 fotos' : 'Subir foto'}
          </Boton>
        </>
      )}
    </Tarjeta>
  )
}
