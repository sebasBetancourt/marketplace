import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { PantallaCentrada } from '@/components/PantallaCentrada'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import type { Usuario } from '@/features/auth/roles'
import { claveAvisoLogin, claveSesion, useLogin, useSesion, useVerificar2FA } from '@/features/auth/sesion'
import { esErrorApi } from '@/lib/api/errores'

type Paso = 'credenciales' | 'codigo'

// Mensajes propios para los códigos de error donde el de la API no alcanza en
// esta pantalla. El resto usa el mensaje que manda la API.
const mensajes: Record<string, string> = {
  canal_no_permitido: 'Esta cuenta es de una ferretería. Ingresa desde la tienda.',
  sesion_invalida: 'Pasó demasiado tiempo. Ingresa tu contraseña de nuevo.',
}

function mensajeDe(error: unknown): { texto: string; tipo: 'error' | 'aviso' } | null {
  if (!error) return null
  if (esErrorApi(error)) {
    const tipo = error.status === 429 ? 'aviso' : 'error'
    return { texto: mensajes[error.codigo] ?? error.message, tipo }
  }
  return { texto: 'Ocurrió un error. Intenta de nuevo.', tipo: 'error' }
}

export function LoginPage() {
  const sesion = useSesion()
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const login = useLogin()
  const verificar = useVerificar2FA()

  const [paso, setPaso] = useState<Paso>('credenciales')
  const [identificador, setIdentificador] = useState('')
  const [password, setPassword] = useState('')
  const [codigo, setCodigo] = useState('')

  const desde = (location.state as { desde?: string } | null)?.desde ?? '/'
  const aviso = queryClient.getQueryData<string>(claveAvisoLogin)

  // Ya hay sesión: no tiene sentido mostrar el login.
  if (sesion.data && !login.isPending && !verificar.isPending) {
    return <Navigate to={sesion.data.debe_cambiar_password ? '/cambiar-password' : desde} replace />
  }

  function entrar(usuario: Usuario) {
    queryClient.removeQueries({ queryKey: claveAvisoLogin })
    queryClient.setQueryData(claveSesion, usuario)
    navigate(usuario.debe_cambiar_password ? '/cambiar-password' : desde, { replace: true })
  }

  function enviarCredenciales(e: FormEvent) {
    e.preventDefault()
    login.mutate(
      { identificador, password },
      {
        onSuccess: (res) => {
          if (res.requiere_2fa) {
            setPassword('') // ya no hace falta tenerla en memoria
            setPaso('codigo')
          } else if (res.usuario) {
            entrar(res.usuario)
          }
        },
      },
    )
  }

  function enviarCodigo(e: FormEvent) {
    e.preventDefault()
    verificar.mutate(codigo, {
      onSuccess: (res) => res.usuario && entrar(res.usuario),
      onError: (err) => {
        // La pre-sesión del 2FA dura 5 minutos: si venció, se vuelve a empezar.
        if (esErrorApi(err) && err.codigo === 'sesion_invalida') {
          setCodigo('')
          setPaso('credenciales')
        }
        // Un código malo se borra para escribir el siguiente sin tener que limpiarlo.
        if (esErrorApi(err) && err.codigo === 'codigo_invalido') setCodigo('')
      },
    })
  }

  if (paso === 'codigo') {
    const error = mensajeDe(verificar.error)
    return (
      <PantallaCentrada titulo="Verificación en dos pasos" subtitulo="Escribe el código de 6 dígitos de tu app de autenticación.">
        <form onSubmit={enviarCodigo} className="flex flex-col gap-4" noValidate>
          {error && <Alerta tipo={error.tipo}>{error.texto}</Alerta>}
          <Campo
            etiqueta="Código"
            name="codigo"
            value={codigo}
            onChange={(e) => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            autoFocus
            required
          />
          <Boton type="submit" cargando={verificar.isPending} disabled={codigo.length !== 6}>
            Verificar
          </Boton>
          <Boton
            type="button"
            variante="texto"
            onClick={() => {
              verificar.reset()
              setCodigo('')
              setPaso('credenciales')
            }}
          >
            Volver
          </Boton>
        </form>
      </PantallaCentrada>
    )
  }

  // Si la pre-sesión del 2FA venció, el error viene de `verificar`.
  const error = mensajeDe(login.error ?? verificar.error)
  return (
    <PantallaCentrada titulo="Ingresar" subtitulo="Con tu email o tu número de celular.">
      <form onSubmit={enviarCredenciales} className="flex flex-col gap-4" noValidate>
        {error ? <Alerta tipo={error.tipo}>{error.texto}</Alerta> : aviso && <Alerta tipo="aviso">{aviso}</Alerta>}
        <Campo
          etiqueta="Email o celular"
          name="identificador"
          value={identificador}
          onChange={(e) => setIdentificador(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          required
        />
        <Campo
          etiqueta="Contraseña"
          name="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          required
        />
        <Boton type="submit" cargando={login.isPending} disabled={!identificador.trim() || !password}>
          Ingresar
        </Boton>
        <p className="text-center text-xs text-zinc-500">
          ¿Olvidaste tu contraseña? Pídele al administrador de tu distribuidora que te la restablezca.
        </p>
      </form>
    </PantallaCentrada>
  )
}
