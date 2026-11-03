import { getSession } from '@/lib/auth/session';
import { listDatabases } from '@/lib/db/connection';
import { ConnectForm } from '@/components/connection/connect-form';
import { DatabasePicker } from '@/components/connection/database-picker';

export default async function ConnectPage() {
  // Already connected (valid cookie + server reachable) → go straight to the picker
  let databases: string[] | null = null;
  if (await getSession()) {
    databases = await listDatabases().catch(() => null);
  }

  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      {databases ? <DatabasePicker initial={databases} /> : <ConnectForm />}
    </main>
  );
}
