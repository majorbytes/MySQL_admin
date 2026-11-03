import { Table2 } from 'lucide-react';
import { decodeParam } from '@/lib/params';

export default async function DatabaseHome({ params }: PageProps<'/db/[database]'>) {
  const database = decodeParam((await params).database);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
      <Table2 className="h-8 w-8" aria-hidden />
      <p className="text-sm">
        Select a table from <span className="font-mono">{database}</span> to browse it.
      </p>
    </div>
  );
}
