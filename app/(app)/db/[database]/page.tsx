import Link from 'next/link';
import { SquareTerminal, Table2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { decodeParam } from '@/lib/params';

export default async function DatabaseHome({ params }: PageProps<'/db/[database]'>) {
  const database = decodeParam((await params).database);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
      <Table2 className="h-8 w-8" aria-hidden />
      <p className="text-sm">
        Select a table from <span className="font-mono">{database}</span> to browse it.
      </p>
      <p className="text-sm">or</p>
      <Button asChild variant="outline">
        <Link href={`/db/${encodeURIComponent(database)}/sql`}>
          <SquareTerminal className="mr-1 h-4 w-4" aria-hidden /> Open the SQL editor
        </Link>
      </Button>
    </div>
  );
}
