import { QueryRunner } from '@/components/query/query-runner';
import { Page } from '@/components/pma/panel';

export default function ServerSqlPage() {
  return (
    <Page className="min-h-full">
      <h2 className="text-base font-medium">Run SQL query/queries on server</h2>
      <QueryRunner database={null} draftKey="server" />
    </Page>
  );
}
