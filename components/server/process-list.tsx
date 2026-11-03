'use client';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, RefreshCw } from 'lucide-react';
import { killProcessAction } from '@/app/actions/server';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { ConfirmSqlDialog } from '@/components/pma/confirm-sql-dialog';
import { SuccessMessage } from '@/components/pma/panel';
import type { ProcessInfo } from '@/lib/server/info';

export function ProcessList({ processes, ownId }: { processes: ProcessInfo[]; ownId: string }) {
  const router = useRouter();
  const [full, setFull] = useState(false);
  const [auto, setAuto] = useState(false);
  const [kill, setKill] = useState<ProcessInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [refreshing, startRefresh] = useTransition();

  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => startRefresh(() => router.refresh()), 5_000);
    return () => clearInterval(t);
  }, [auto, router]);

  const confirmKill = () =>
    start(async () => {
      if (!kill) return;
      setError(null);
      const res = await killProcessAction({ id: kill.id });
      if (!res.ok) return setError(res.error);
      setFlash(`Thread ${kill.id} was successfully killed.`);
      setKill(null);
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-3">
      {flash && <SuccessMessage message={flash} onDismiss={() => setFlash(null)} />}
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <Button variant="outline" size="sm" onClick={() => startRefresh(() => router.refresh())} disabled={refreshing}>
          {refreshing ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1 h-3.5 w-3.5" />} Refresh
        </Button>
        <div className="flex items-center gap-2">
          <Checkbox id="auto" checked={auto} onCheckedChange={(v) => setAuto(v === true)} />
          <Label htmlFor="auto" className="font-normal">Auto-refresh (5 s)</Label>
        </div>
        <div className="flex items-center gap-2">
          <Checkbox id="full" checked={full} onCheckedChange={(v) => setFull(v === true)} />
          <Label htmlFor="full" className="font-normal">Show full queries</Label>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="pma-table">
          <thead>
            <tr>
              <th />
              <th className="text-right">ID</th>
              <th>User</th>
              <th>Host</th>
              <th>Database</th>
              <th>Command</th>
              <th className="text-right">Time</th>
              <th>Status</th>
              <th>SQL query</th>
            </tr>
          </thead>
          <tbody>
            {processes.map((p) => (
              <tr key={p.id}>
                <td>
                  {p.id === ownId ? (
                    <span className="text-xs text-muted-foreground">(this page)</span>
                  ) : p.command === 'Daemon' ? null : (
                    <button type="button" className="text-xs text-destructive hover:underline" onClick={() => { setError(null); setKill(p); }}>
                      Kill
                    </button>
                  )}
                </td>
                <td className="text-right tabular-nums">{p.id}</td>
                <td>{p.user}</td>
                <td>{p.host}</td>
                <td>{p.db ?? <span className="italic text-muted-foreground">None</span>}</td>
                <td>{p.command}</td>
                <td className="text-right tabular-nums">{p.time}</td>
                <td>{p.state || '---'}</td>
                <td className="max-w-[40rem] font-mono text-xs">
                  {p.info == null ? '---' : full ? <span className="whitespace-pre-wrap">{p.info}</span> : <span className="block truncate" title={p.info}>{p.info}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ConfirmSqlDialog
        open={!!kill}
        title={`Kill thread ${kill?.id ?? ''}`}
        description={kill && <>Connection of <span className="font-mono">{kill.user}@{kill.host}</span>{kill.db && <> on <span className="font-mono">{kill.db}</span></>}.</>}
        sql={kill ? [`KILL ${kill.id}`] : []}
        confirmLabel="Kill"
        pending={pending}
        error={error}
        onConfirm={confirmKill}
        onCancel={() => setKill(null)}
      />
    </div>
  );
}
