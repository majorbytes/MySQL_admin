import { getSession } from '@/lib/auth/session';
import { listDatabases } from '@/lib/db/connection';
import { ConnectForm } from '@/components/connection/connect-form';
import { DatabasePicker } from '@/components/connection/database-picker';
import { ThemeToggle } from '@/components/theme-toggle';

export default async function ConnectPage() {
  // Already connected (valid cookie + server reachable) → go straight to the picker
  let databases: string[] | null = null;
  if (await getSession()) {
    databases = await listDatabases().catch(() => null);
  }

  return (
    <main className="relative flex min-h-dvh items-center justify-center p-6">
      <ThemeToggle className="absolute right-4 top-4" />
      {databases ? <DatabasePicker initial={databases} /> : <ConnectForm />}
    </main>
  );
}
