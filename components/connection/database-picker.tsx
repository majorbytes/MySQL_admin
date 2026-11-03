'use client';
import Link from 'next/link';
import { useMemo, useState, useTransition } from 'react';
import { Database, LogOut, RefreshCw, Search } from 'lucide-react';
import { disconnectAction, refreshDatabasesAction } from '@/app/actions/connection';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { SYSTEM_SCHEMAS } from '@/lib/db/types';

export function DatabasePicker({ initial }: { initial: string[] }) {
  const [databases, setDatabases] = useState(initial);
  const [query, setQuery] = useState('');
  const [showSystem, setShowSystem] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, startRefresh] = useTransition();
  const [leaving, startLeave] = useTransition();

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return databases.filter((d) => (showSystem || !SYSTEM_SCHEMAS.has(d)) && (!q || d.toLowerCase().includes(q)));
  }, [databases, query, showSystem]);

  const refresh = () =>
    startRefresh(async () => {
      const res = await refreshDatabasesAction();
      if (res.ok) {
        setDatabases(res.data);
        setError(null);
      } else setError(res.error);
    });

  return (
    <Card className="w-full max-w-md">
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div className="space-y-1.5">
          <CardTitle>Select a database</CardTitle>
          <CardDescription>{databases.length} available to this user</CardDescription>
        </div>
        <div className="flex gap-1">
          <Button variant="ghost" size="icon" onClick={refresh} disabled={refreshing} aria-label="Refresh databases">
            <RefreshCw className={refreshing ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
          </Button>
          <Button variant="ghost" size="icon" onClick={() => startLeave(() => disconnectAction())} disabled={leaving} aria-label="Disconnect">
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden />
          <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter databases…" aria-label="Filter databases" className="pl-8" />
        </div>
        <div className="flex items-center gap-2">
          <Checkbox id="show-system" checked={showSystem} onCheckedChange={(v) => setShowSystem(v === true)} />
          <Label htmlFor="show-system" className="font-normal">Show system schemas</Label>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <ScrollArea className="h-72 rounded-md border">
          {visible.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">No databases match.</p>
          ) : (
            <ul className="p-1">
              {visible.map((d) => (
                <li key={d}>
                  <Link
                    href={`/db/${encodeURIComponent(d)}`}
                    className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Database className="h-4 w-4 text-muted-foreground" aria-hidden />
                    <span className="truncate font-mono">{d}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </ScrollArea>
      </CardContent>
    </Card>
  );
}
