import { useQuery } from '@tanstack/react-query'
import { PageHeader } from '@/components/PageHeader'
import { useUsuario } from '@/features/auth/contexto'
import { api } from '@/lib/api/client'

export function DashboardPage() {
  const usuario = useUsuario()
  const estado = useQuery({
    queryKey: ['health', 'ready'],
    queryFn: async () => {
      const { data, error } = await api.GET('/health/ready')
      if (error) throw new Error(error.error.message)
      return data
    },
  })

  return (
    <>
      <PageHeader titulo={`Hola, ${usuario.nombre.split(' ')[0]}`} />
      <p className="text-sm">
        API:{' '}
        {estado.isPending && <span className="text-zinc-500">consultando…</span>}
        {estado.isSuccess && <span className="text-green-700">en línea</span>}
        {estado.isError && <span className="text-red-700">sin conexión ({estado.error.message})</span>}
      </p>
    </>
  )
}
