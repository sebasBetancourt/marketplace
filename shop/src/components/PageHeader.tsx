type Props = {
  titulo: string;
  descripcion?: string;
};

export function PageHeader({ titulo, descripcion }: Props) {
  return (
    <header className="mb-4">
      <h1 className="text-2xl font-bold text-zinc-900">{titulo}</h1>
      {descripcion && <p className="mt-1 text-sm text-zinc-600">{descripcion}</p>}
    </header>
  );
}
