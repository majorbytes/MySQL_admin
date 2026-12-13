import { getSession } from '@/lib/auth/session';
import { decodeParam } from '@/lib/params';
import { getDesignerModel } from '@/lib/explorer/designer';
import { readStore } from '@/lib/store/app-store';
import { Page } from '@/components/pma/panel';
import { Designer } from '@/components/designer/designer';

export default async function DesignerPage({ params }: PageProps<'/db/[database]/designer'>) {
  const database = decodeParam((await params).database);
  const cfg = await getSession();
  const [model, saved] = await Promise.all([
    getDesignerModel(database),
    cfg ? readStore(cfg, (s) => s.designer[database] ?? null).catch(() => null) : null,
  ]);
  return (
    <Page className="max-w-none">
      <Designer key={database} model={model} saved={saved} />
    </Page>
  );
}
