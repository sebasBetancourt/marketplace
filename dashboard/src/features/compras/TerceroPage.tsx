import { ArrowLeft, UserRound } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'
import { EstadoVacio } from '@/components/EstadoVacio'
import { PageHeader } from '@/components/PageHeader'
import { Tarjeta } from '@/components/Tarjeta'
import { Alerta } from '@/components/ui/Alerta'
import { useTercero } from '@/features/compras/api'
import { FormularioTercero } from '@/features/compras/FormularioTercero'
import { esErrorApi } from '@/lib/api/errores'

function Volver() {
  return (
    <Link to="/compras?vista=terceros" className="mb-2 inline-flex items-center gap-1 text-sm text-zinc-600 hover:text-zinc-900">
      <ArrowLeft className="size-4" aria-hidden="true" /> Terceros
    </Link>
  )
}

// /compras/terceros/nuevo y /compras/terceros/:id
export function TerceroPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const nuevo = id === 'nuevo'
  const consulta = useTercero(nuevo ? undefined : Number(id))

  if (consulta.isError) {
    return (
      <>
        <Volver />
        {esErrorApi(consulta.error, 404) ? (
          <EstadoVacio icono={UserRound} titulo="No encontramos este tercero" descripcion="Puede que el enlace esté incompleto." />
        ) : (
          <Alerta tipo="error">No pudimos cargarlo. {consulta.error.message}</Alerta>
        )}
      </>
    )
  }
  if (!nuevo && !consulta.data) return <div className="h-64 animate-pulse rounded-xl bg-white" aria-label="Cargando" />
  return (
    <div className="mx-auto max-w-3xl">
      <Volver />
      <PageHeader titulo={consulta.data?.razon_social ?? 'Agregar tercero'} icono={UserRound} />
      <Tarjeta className="p-5">
        <FormularioTercero
          key={consulta.data?.id ?? 'nuevo'}
          tercero={consulta.data}
          onGuardado={(t) => nuevo && navigate(`/compras/terceros/${t.id}`, { replace: true })}
        />
      </Tarjeta>
    </div>
  )
}
