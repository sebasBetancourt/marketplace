type Props = {
  tamano?: number
  className?: string
}

// Logo de S.T.A.R. Es un círculo blanco: sobre fondos claros se le pone un
// borde (className="ring-1 ring-zinc-200") para que no se pierda.
export function Logo({ tamano = 40, className = '' }: Props) {
  return (
    <img
      src="/logo-star.png"
      alt="S.T.A.R"
      width={tamano}
      height={tamano}
      className={`shrink-0 rounded-full ${className}`}
    />
  )
}
