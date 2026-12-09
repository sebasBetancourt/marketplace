import type { ComponentProps } from 'react'
import { Campo } from '@/components/ui/Campo'

type Props = Omit<ComponentProps<typeof Campo>, 'value' | 'onChange'> & {
  value: string
  onChange: (codigo: string) => void
}

// Código de 6 dígitos de la app de autenticación: solo números, teclado
// numérico en el celular y autocompletado del código cuando el sistema lo ofrece.
export function CampoCodigo({ value, onChange, ...props }: Props) {
  return (
    <Campo
      {...props}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9]{6}"
      maxLength={6}
    />
  )
}
