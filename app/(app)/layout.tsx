import { redirect } from 'next/navigation';
import { getSession, listSessions } from '@/lib/auth/session';
import { listServerPresets } from '@/lib/servers';
import { listDatabases } from '@/lib/db/connection';
import { AppShell } from '@/components/shell/app-shell';

export default async function AppLayout({ children }: LayoutProps<'/'>) {
  const cfg = await getSession();
  if (!cfg) redirect('/connect');
  const databases = await listDatabases().catch(() => null);
  if (!databases) redirect('/connect'); // server unreachable or credentials revoked

  const sessions = await listSessions();
  return (
    <AppShell
      host={cfg.port === 3306 ? cfg.host : `${cfg.host}:${cfg.port}`}
      scope={`${cfg.user}@${cfg.host.toLowerCase()}:${cfg.port}`}
      current={{ host: cfg.host, port: cfg.port, user: cfg.user }}
      sessions={sessions}
      presets={listServerPresets()}
      databases={databases}
    >
      {children}
    </AppShell>
  );
}
