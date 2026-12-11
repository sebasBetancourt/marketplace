import { Building2 } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { Alerta } from '@/components/ui/Alerta'
import { useEditarMiDistribuidora, useMiDistribuidora } from '@/features/proveedores/api'
import { FormularioProveedor } from '@/features/proveedores/FormularioProveedor'

// "Mi distribuidora": cada proveedor edita sus datos y quién ve sus precios.
export function MiDistribuidoraPage() {
  const consulta = useMiDistribuidora()
  const editar = useEditarMiDistribuidora()

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader titulo="Mi distribuidora" icono={Building2} />
      {consulta.isError && <Alerta tipo="error">No pudimos cargar tu distribuidora. {consulta.error.message}</Alerta>}
      {consulta.isPending && <div className="h-64 animate-pulse rounded-xl bg-white" aria-label="Cargando" />}
      {consulta.data && (
        <FormularioProveedor
          proveedor={consulta.data}
          guardar={(d, cb) => editar.mutate(d, cb)}
          guardando={editar.isPending}
        />
      )}
    </div>
  )
}
