import { useEffect, useState, type FormEvent } from 'react'
import QRCode from 'qrcode'
import { Alerta } from '@/components/ui/Alerta'
import { Boton } from '@/components/ui/Boton'
import { Campo } from '@/components/ui/Campo'
import { CampoCodigo } from '@/components/ui/CampoCodigo'
import { useUsuario } from '@/features/auth/contexto'
import { useActivar2FA, useConfigurar2FA, useDesactivar2FA } from '@/features/auth/sesion'
import { esErrorApi } from '@/lib/api/errores'

// Sección "Verificación en dos pasos" de la pantalla de seguridad.
export function DosPasos() {
  const usuario = useUsuario()
  const [exito, setExito] = useState<string | null>(null)

  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-5 shadow-xs">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold">Verificación en dos pasos</h2>
          <p className="mt-1 max-w-xl text-sm text-zinc-600">
            Además de la contraseña, pide un código de 6 dígitos de una app como Google Authenticator o Authy. Si alguien
            consigue tu contraseña, igual no puede entrar sin tu celular.
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${
            usuario.dos_pasos ? 'bg-green-100 text-green-800' : 'bg-zinc-100 text-zinc-600'
          }`}
        >
          {usuario.dos_pasos ? 'Activa' : 'Apagada'}
        </span>
      </div>

      <div className="mt-6">
        {exito && (
          <div className="mb-4">
            <Alerta tipo="info">{exito}</Alerta>
          </div>
        )}
        {usuario.dos_pasos ? (
          <Desactivar onListo={() => setExito('La verificación en dos pasos quedó apagada.')} />
        ) : (
          <Activar
            onListo={() =>
              setExito('Listo: desde ahora te pediremos el código al ingresar. Cerramos tus sesiones en otros dispositivos.')
            }
          />
        )}
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Activar: 1) generar secreto, 2) escanear QR, 3) confirmar con un código
// ---------------------------------------------------------------------------

function Activar({ onListo }: { onListo: () => void }) {
  const configurar = useConfigurar2FA()
  const activar = useActivar2FA()
  const [codigo, setCodigo] = useState('')
  const [qr, setQr] = useState<string | null>(null)

  const datos = configurar.data

  // El QR se genera en el navegador: el secreto nunca sale hacia un servicio externo.
  useEffect(() => {
    if (!datos) return
    let vigente = true
    QRCode.toDataURL(datos.otpauth_url, { width: 200, margin: 1, errorCorrectionLevel: 'M' })
      .then((url) => vigente && setQr(url))
      .catch(() => vigente && setQr(null))
    return () => {
      vigente = false
    }
  }, [datos])

  if (!datos) {
    return (
      <div className="flex flex-col items-start gap-3">
        {configurar.error && <Alerta tipo="error">{configurar.error.message}</Alerta>}
        <Boton onClick={() => configurar.mutate()} cargando={configurar.isPending}>
          Activar verificación en dos pasos
        </Boton>
      </div>
    )
  }

  function confirmar(e: FormEvent) {
    e.preventDefault()
    activar.mutate(codigo, {
      onSuccess: () => {
        configurar.reset() // se olvida el secreto
        onListo()
      },
      onError: () => setCodigo(''),
    })
  }

  return (
    <div className="grid gap-6 md:grid-cols-[auto_1fr]">
      <div className="flex flex-col items-center gap-2">
        {qr ? (
          <img src={qr} alt="Código QR para tu app de autenticación" width={200} height={200} className="rounded-md border border-zinc-200" />
        ) : (
          <div className="flex h-[200px] w-[200px] items-center justify-center rounded-md border border-zinc-200 text-xs text-zinc-500">
            Generando QR…
          </div>
        )}
      </div>

      <form onSubmit={confirmar} className="flex max-w-sm flex-col gap-4" noValidate>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-zinc-700">
          <li>Abre Google Authenticator, Authy o la app que uses.</li>
          <li>Agrega una cuenta y escanea el código QR.</li>
          <li>Escribe el código de 6 dígitos que te muestra.</li>
        </ol>

        <ClaveManual secreto={datos.secreto} />

        {activar.error && (
          <Alerta tipo="error">
            {esErrorApi(activar.error) && activar.error.codigo === 'codigo_invalido'
              ? 'El código no coincide. Revisa que la hora de tu celular sea automática e intenta con el código nuevo.'
              : activar.error.message}
          </Alerta>
        )}
        <CampoCodigo etiqueta="Código de 6 dígitos" value={codigo} onChange={setCodigo} autoFocus />
        <div className="flex gap-2">
          <Boton type="submit" cargando={activar.isPending} disabled={codigo.length !== 6}>
            Activar
          </Boton>
          <Boton
            type="button"
            variante="secundario"
            onClick={() => {
              configurar.reset()
              activar.reset()
              setCodigo('')
            }}
          >
            Cancelar
          </Boton>
        </div>
      </form>
    </div>
  )
}

// Para quien no puede escanear: la clave se escribe a mano en la app.
function ClaveManual({ secreto }: { secreto: string }) {
  const [copiado, setCopiado] = useState(false)
  const agrupado = secreto.match(/.{1,4}/g)?.join(' ') ?? secreto

  return (
    <details className="rounded-md border border-zinc-200 px-3 py-2 text-sm">
      <summary className="cursor-pointer text-zinc-700">¿No puedes escanear? Escribe la clave a mano</summary>
      <div className="mt-2 flex items-center gap-2">
        <code className="rounded bg-zinc-100 px-2 py-1 font-mono text-xs tracking-wider select-all">{agrupado}</code>
        <Boton
          type="button"
          variante="texto"
          className="!px-1 !py-0 text-xs"
          onClick={() =>
            navigator.clipboard.writeText(secreto).then(
              () => setCopiado(true),
              () => setCopiado(false),
            )
          }
        >
          {copiado ? 'Copiada' : 'Copiar'}
        </Boton>
      </div>
      <p className="mt-1 text-xs text-zinc-500">Tipo: basada en tiempo. No la compartas con nadie.</p>
    </details>
  )
}

// ---------------------------------------------------------------------------
// Desactivar: pide contraseña y un código vigente
// ---------------------------------------------------------------------------

function Desactivar({ onListo }: { onListo: () => void }) {
  const desactivar = useDesactivar2FA()
  const [abierto, setAbierto] = useState(false)
  const [password, setPassword] = useState('')
  const [codigo, setCodigo] = useState('')

  if (!abierto) {
    return (
      <Boton variante="secundario" onClick={() => setAbierto(true)}>
        Desactivar
      </Boton>
    )
  }

  function enviar(e: FormEvent) {
    e.preventDefault()
    desactivar.mutate(
      { password, codigo },
      {
        onSuccess: () => {
          setAbierto(false)
          onListo()
        },
        onError: () => setCodigo(''),
      },
    )
  }

  return (
    <form onSubmit={enviar} className="flex max-w-sm flex-col gap-4" noValidate>
      <Alerta tipo="aviso">Sin la verificación en dos pasos, tu cuenta queda protegida solo por la contraseña.</Alerta>
      {desactivar.error && <Alerta tipo="error">{desactivar.error.message}</Alerta>}
      <Campo
        etiqueta="Contraseña"
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        autoComplete="current-password"
        autoFocus
      />
      <CampoCodigo etiqueta="Código de tu app" value={codigo} onChange={setCodigo} />
      <div className="flex gap-2">
        <Boton type="submit" variante="secundario" cargando={desactivar.isPending} disabled={!password || codigo.length !== 6}>
          Desactivar
        </Boton>
        <Boton
          type="button"
          variante="texto"
          onClick={() => {
            setAbierto(false)
            desactivar.reset()
          }}
        >
          Cancelar
        </Boton>
      </div>
    </form>
  )
}
