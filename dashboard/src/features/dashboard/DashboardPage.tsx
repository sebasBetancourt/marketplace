import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Alerta } from '@/components/ui/Alerta'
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
      {usuario.rol === 'superadmin' && !usuario.dos_pasos && (
        <div className="mb-6 max-w-2xl">
          <Alerta tipo="aviso">
            Tu cuenta ve toda la plataforma y solo la protege una contraseña.{' '}
            <Link to="/seguridad" className="font-medium underline">
              Activa la verificación en dos pasos
            </Link>
            .
          </Alerta>
        </div>
      )}
      <p className="text-sm">
        API:{' '}
        {estado.isPending && <span className="text-zinc-500">consultando…</span>}
        {estado.isSuccess && <span className="text-green-700">en línea</span>}
        {estado.isError && <span className="text-red-700">sin conexión ({estado.error.message})</span>}
      </p>
    </>
  )
}
