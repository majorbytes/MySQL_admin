import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth/session';
import { listDatabases } from '@/lib/db/connection';
import { ConnectForm } from '@/components/connection/connect-form';
import { ThemeToggle } from '@/components/theme-toggle';

export default async function ConnectPage() {
  // Already connected (valid cookie + server reachable) → straight to the server home page
  if (await getSession()) {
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
      <ConnectForm />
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
