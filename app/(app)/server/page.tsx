import Link from 'next/link';
import { Database, Globe, KeyRound, Palette, Settings } from 'lucide-react';
import { getServerInfo } from '@/lib/server/info';
import { Page, Panel } from '@/components/pma/panel';
import { ThemeSelect } from '@/components/server/theme-select';
import pkg from '@/package.json';

export default async function ServerHome() {
  const info = await getServerInfo();
  const next = pkg.dependencies.next;
  const mysql2 = pkg.dependencies.mysql2;

  return (
    <Page className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]">
      <div className="flex flex-col gap-4">
        <Panel title="General settings" icon={<Settings className="h-4 w-4" aria-hidden />}>
          <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-sm">
            <dt className="flex items-center gap-1.5">
              <KeyRound className="h-3.5 w-3.5 text-muted-foreground" aria-hidden /> Server connection collation
            </dt>
            <dd className="font-mono">{info.collationConnection}</dd>
            <dt className="flex items-center gap-1.5">
              <Database className="h-3.5 w-3.5 text-muted-foreground" aria-hidden /> Databases
            </dt>
            <dd>
              <Link href="/server/databases" className="pma-link">Manage databases</Link>
              <span className="text-muted-foreground"> · </span>
              <Link href="/server/users" className="pma-link">User accounts</Link>
            </dd>
          </dl>
        </Panel>
        <Panel title="Appearance settings" icon={<Palette className="h-4 w-4" aria-hidden />}>
          <div className="flex items-center gap-4 text-sm">
            <span>Theme</span>
            <ThemeSelect />
          </div>
        </Panel>
      </div>

      <div className="flex flex-col gap-4">
        <Panel title="Database server" icon={<Database className="h-4 w-4" aria-hidden />}>
          <ul className="list-disc space-y-1.5 pl-5 text-sm marker:text-muted-foreground">
            <li>Server: {info.transport}</li>
            <li>Server type: {info.serverType}</li>
            <li>Server connection: {info.ssl ? `SSL is used (${info.ssl})` : 'SSL is not being used'}</li>
            <li>Server version: {info.version}{info.versionComment && ` - ${info.versionComment}`}</li>
            <li>Protocol version: {info.protocolVersion}</li>
            <li>User: {info.currentUser}</li>
            <li>Server charset: {info.charset}</li>
          </ul>
        </Panel>
        <Panel title="Web server" icon={<Globe className="h-4 w-4" aria-hidden />}>
          <ul className="list-disc space-y-1.5 pl-5 text-sm marker:text-muted-foreground">
            <li>Node.js {process.version}</li>
            <li>Next.js {next.replace(/^\^/, '')}</li>
            <li>Database client: mysql2 {mysql2.replace(/^\^/, '')}</li>
            <li>App version: {pkg.name} {pkg.version}</li>
          </ul>
        </Panel>
      </div>
    </Page>
  );
}
