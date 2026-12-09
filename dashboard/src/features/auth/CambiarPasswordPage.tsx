import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import { PantallaCentrada } from '@/components/PantallaCentrada'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { useCambiarPassword, useLogout, useSesion } from '@/features/auth/sesion'
import { esErrorApi } from '@/lib/api/errores'

const MINIMO = 10

// A qué campo pertenece cada error de la API.
const campoDeError: Record<string, string> = {
  password_actual_incorrecta: 'actual',
  password_invalida: 'nueva',
  codigo_requerido: 'codigo',
  codigo_invalido: 'codigo',
}

export function CambiarPasswordPage() {
  const sesion = useSesion()
  const navigate = useNavigate()
  const cambiar = useCambiarPassword()
  const logout = useLogout()

  const [actual, setActual] = useState('')
  const [nueva, setNueva] = useState('')
  const [confirmacion, setConfirmacion] = useState('')
  const [codigo, setCodigo] = useState('')
  const [errores, setErrores] = useState<Record<string, string>>({})
  const [general, setGeneral] = useState<string | null>(null)

  if (sesion.isPending) return null
  if (!sesion.data) return <Navigate to="/login" replace />

  const usuario = sesion.data
  const obligatorio = usuario.debe_cambiar_password

  function validar(): Record<string, string> {
    const e: Record<string, string> = {}
    if (!actual) e.actual = 'Escribe tu contraseña actual'
    if (nueva.length < MINIMO) e.nueva = `Debe tener al menos ${MINIMO} caracteres`
    else if (nueva === actual) e.nueva = 'Debe ser distinta a la actual'
    if (confirmacion !== nueva) e.confirmacion = 'No coincide con la contraseña nueva'
    if (usuario.dos_pasos && !/^\d{6}$/.test(codigo)) e.codigo = 'Escribe el código de 6 dígitos'
    return e
  }

  function enviar(ev: FormEvent) {
    ev.preventDefault()
    setGeneral(null)
    const e = validar()
    setErrores(e)
    if (Object.keys(e).length > 0) return

    cambiar.mutate(
      { password_actual: actual, password_nueva: nueva, codigo: usuario.dos_pasos ? codigo : undefined },
      {
        onSuccess: () => navigate('/', { replace: true }),
        onError: (err) => {
          if (esErrorApi(err) && campoDeError[err.codigo]) {
            setErrores({ [campoDeError[err.codigo]]: err.message })
          } else {
            setGeneral(err.message)
          }
        },
      },
    )
  }

  return (
    <PantallaCentrada
      titulo="Cambiar contraseña"
      subtitulo={
        obligatorio
          ? 'Un administrador restableció tu contraseña. Crea una nueva para continuar.'
          : 'Al cambiarla se cierran tus sesiones en otros dispositivos.'
      }
    >
      <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
        {general && <Alerta tipo="error">{general}</Alerta>}
        {/* Para que el gestor de contraseñas sepa de qué cuenta se trata. */}
        <input type="hidden" name="username" autoComplete="username" value={usuario.email ?? usuario.telefono ?? ''} />
        <Campo
          etiqueta={obligatorio ? 'Contraseña temporal' : 'Contraseña actual'}
          type="password"
          value={actual}
          onChange={(e) => setActual(e.target.value)}
          autoComplete="current-password"
          error={errores.actual}
          autoFocus
        />
        <Campo
          etiqueta="Contraseña nueva"
          type="password"
          value={nueva}
          onChange={(e) => setNueva(e.target.value)}
          autoComplete="new-password"
          ayuda={`Mínimo ${MINIMO} caracteres.`}
          error={errores.nueva}
        />
        <Campo
          etiqueta="Repite la contraseña nueva"
          type="password"
          value={confirmacion}
          onChange={(e) => setConfirmacion(e.target.value)}
          autoComplete="new-password"
          error={errores.confirmacion}
        />
        {usuario.dos_pasos && (
          <Campo
            etiqueta="Código de verificación"
            value={codigo}
            onChange={(e) => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            error={errores.codigo}
          />
        )}
        <Boton type="submit" cargando={cambiar.isPending}>
          Guardar contraseña
        </Boton>
        {obligatorio ? (
          <Boton type="button" variante="texto" onClick={() => logout.mutate(undefined, { onSettled: () => navigate('/login', { replace: true }) })}>
            Cerrar sesión
          </Boton>
        ) : (
          <Link to="/" className="text-center text-sm text-zinc-600 hover:underline">
            Cancelar
          </Link>
        )}
      </form>
    </PantallaCentrada>
  )
}
