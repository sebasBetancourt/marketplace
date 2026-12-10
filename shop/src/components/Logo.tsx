import Image from "next/image";
import logo from "../../public/logo-star.png";

type Props = {
  tamano?: number;
  className?: string;
  prioridad?: boolean;
};

// Logo de S.T.A.R. Es un círculo blanco: sobre fondos claros se le pone un
// borde (className="ring-1 ring-zinc-200") para que no se pierda.
export function Logo({ tamano = 40, className = "", prioridad }: Props) {
  return (
    <Image
      src={logo}
      alt="S.T.A.R"
      width={tamano}
      height={tamano}
      priority={prioridad}
      className={`shrink-0 rounded-full ${className}`}
    />
  );
}
