import { getGlobal, getReplicationStatus, getServerStartedAt } from '@/lib/server/info';
import { Notice, Page } from '@/components/pma/panel';
import { StatusSubnav } from '@/components/server/status-subnav';
import { formatBytes, formatInt } from '@/lib/explorer/format';

export const dynamic = 'force-dynamic';

function uptime(s: number) {
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3_600);
  const m = Math.floor((s % 3_600) / 60);
  const sec = s % 60;
  return `${d} days, ${h} hours, ${m} minutes and ${sec} seconds`;
}

export default async function StatusPage() {
  const [status, replication, startedAt] = await Promise.all([getGlobal('STATUS'), getReplicationStatus(), getServerStartedAt()]);
  const n = (k: string) => Number(status[k] ?? 0);
  const up = n('Uptime');
  const hours = Math.max(up / 3600, 1 / 3600);
  const received = n('Bytes_received');
  const sent = n('Bytes_sent');
  const conns = n('Connections');
  const perHour = (v: number) => (v / hours).toFixed(v / hours < 10 ? 2 : 0);
  const pct = (v: number) => (conns ? `${((v / conns) * 100).toFixed(2)}%` : '—');

  return (
    <Page>
      <StatusSubnav />
      <div>
        <h2 className="text-lg font-semibold">Network traffic since startup: {formatBytes(received + sent)}</h2>
        <p className="text-sm text-muted-foreground">
          This server has been running for {uptime(up)}.{startedAt && ` It started up on ${startedAt}.`}
        </p>
      </div>

      <div className="flex flex-wrap items-start gap-6">
        <table className="pma-table min-w-0">
          <thead>
            <tr>
              <th>Traffic</th>
              <th className="text-right">#</th>
              <th className="text-right">ø per hour</th>
            </tr>
          </thead>
          <tbody>
            <tr><td>Received</td><td className="text-right tabular-nums">{formatBytes(received)}</td><td className="text-right tabular-nums">{formatBytes(received / hours)}</td></tr>
            <tr><td>Sent</td><td className="text-right tabular-nums">{formatBytes(sent)}</td><td className="text-right tabular-nums">{formatBytes(sent / hours)}</td></tr>
          </tbody>
          <tfoot>
            <tr><td>Total</td><td className="text-right tabular-nums">{formatBytes(received + sent)}</td><td className="text-right tabular-nums">{formatBytes((received + sent) / hours)}</td></tr>
          </tfoot>
        </table>

        <table className="pma-table min-w-0">
          <thead>
            <tr>
              <th>Connections</th>
              <th className="text-right">#</th>
              <th className="text-right">ø per hour</th>
              <th className="text-right">%</th>
            </tr>
          </thead>
          <tbody>
            <tr><td>Max. concurrent connections</td><td className="text-right tabular-nums">{formatInt(n('Max_used_connections'))}</td><td className="text-right">---</td><td className="text-right">---</td></tr>
            <tr><td>Failed attempts</td><td className="text-right tabular-nums">{formatInt(n('Aborted_connects'))}</td><td className="text-right tabular-nums">{perHour(n('Aborted_connects'))}</td><td className="text-right tabular-nums">{pct(n('Aborted_connects'))}</td></tr>
            <tr><td>Aborted</td><td className="text-right tabular-nums">{formatInt(n('Aborted_clients'))}</td><td className="text-right tabular-nums">{perHour(n('Aborted_clients'))}</td><td className="text-right tabular-nums">{pct(n('Aborted_clients'))}</td></tr>
          </tbody>
          <tfoot>
            <tr><td>Total</td><td className="text-right tabular-nums">{formatInt(conns)}</td><td className="text-right tabular-nums">{perHour(conns)}</td><td className="text-right">100.00%</td></tr>
          </tfoot>
        </table>

        <table className="pma-table min-w-0">
          <thead>
            <tr>
              <th>Queries</th>
              <th className="text-right">#</th>
              <th className="text-right">ø per hour</th>
            </tr>
          </thead>
          <tbody>
            <tr><td>Questions</td><td className="text-right tabular-nums">{formatInt(n('Questions'))}</td><td className="text-right tabular-nums">{perHour(n('Questions'))}</td></tr>
            <tr><td>Slow queries</td><td className="text-right tabular-nums">{formatInt(n('Slow_queries'))}</td><td className="text-right tabular-nums">{perHour(n('Slow_queries'))}</td></tr>
            <tr><td>Threads connected</td><td className="text-right tabular-nums">{formatInt(n('Threads_connected'))}</td><td className="text-right">---</td></tr>
            <tr><td>Threads running</td><td className="text-right tabular-nums">{formatInt(n('Threads_running'))}</td><td className="text-right">---</td></tr>
          </tbody>
        </table>
      </div>

      {replication.primary || replication.replica ? (
        <>
          <Notice>
            This server works as{' '}
            <strong>{replication.primary && replication.replica ? 'primary and replica' : replication.primary ? 'primary' : 'replica'}</strong>{' '}
            in a <strong>replication</strong> process.
          </Notice>
          <div className="space-y-3">
            <h2 className="text-lg font-semibold">Replication status</h2>
            {replication.primary && <KvTable title="Primary status" data={replication.primary} />}
            {replication.replica && <KvTable title="Replica status" data={replication.replica} />}
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Replication is not configured on this server (or you lack the REPLICATION CLIENT privilege).</p>
      )}
    </Page>
  );
}

function KvTable({ title, data }: { title: string; data: Record<string, string> }) {
  return (
    <div className="space-y-1">
      <h3 className="font-medium">{title}</h3>
      <table className="pma-table min-w-0">
        <thead>
          <tr><th>Variable</th><th>Value</th></tr>
        </thead>
        <tbody>
          {Object.entries(data).map(([k, v]) => (
            <tr key={k}><td>{k}</td><td className="font-mono text-xs">{v}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
