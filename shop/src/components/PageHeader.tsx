type Props = {
  titulo: string;
  descripcion?: string;
};

export function PageHeader({ titulo, descripcion }: Props) {
  return (
    <header className="mb-6">
      <h1 className="text-2xl font-semibold">{titulo}</h1>
      {descripcion && <p className="mt-1 text-sm text-zinc-500">{descripcion}</p>}
    </header>
  );
}
