import { redirect } from 'next/navigation';
import { getSession, listSessions } from '@/lib/auth/session';
import { listServerPresets } from '@/lib/servers';
import { listDatabases } from '@/lib/db/connection';
import { ConnectForm } from '@/components/connection/connect-form';
import { ThemeToggle } from '@/components/theme-toggle';

export default async function ConnectPage({ searchParams }: PageProps<'/connect'>) {
  const sp = await searchParams;
  const adding = sp.add === '1';
  // Already connected (valid cookie + server reachable) → straight to the server home page,
  // unless you are signing in to another server
  if (!adding && (await getSession())) {
    const reachable = await listDatabases().then(() => true, () => false);
    if (reachable) redirect('/server');
  }

  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center gap-6 p-6">
      <ThemeToggle className="absolute top-4 right-4" />
      <p className="text-3xl font-bold tracking-tight select-none">
        <span className="text-link">MySQL</span>
        <span className="text-amber-500">Admin</span>
      </p>
      <ConnectForm
        presets={listServerPresets()}
        sessions={await listSessions()}
        initialPreset={typeof sp.preset === 'string' ? sp.preset : undefined}
        initialSaved={typeof sp.saved === 'string' ? sp.saved : undefined}
        adding={adding}
      />
      <p className="text-[13px] text-muted-foreground">
        New here?{' '}
        <a href="/help/getting-started#signing-in" target="_blank" rel="noreferrer" className="text-link hover:underline">
          Help with signing in
        </a>
        <span aria-hidden> · </span>
        <a href="/help" target="_blank" rel="noreferrer" className="text-link hover:underline">
          Help center
        </a>
      </p>
    </main>
  );
}
