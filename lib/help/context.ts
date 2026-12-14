// Maps an app route to the help topic (and section) that explains it.

export const REPO_URL = 'https://github.com/majorbytes/squeal-admin';

type Rule = [RegExp, string];

// First match wins, so more specific routes come first.
const RULES: Rule[] = [
  [/^\/connect/, 'getting-started#signing-in'],
  [/^\/server\/databases/, 'databases#the-databases-tab'],
  [/^\/server\/sql/, 'sql#the-sql-editor'],
  [/^\/server\/status\/processes/, 'monitoring#processes'],
  [/^\/server\/status\/monitor/, 'monitoring#monitor'],
  [/^\/server\/status\/advisor/, 'monitoring#advisor'],
  [/^\/server\/status/, 'monitoring#status'],
  [/^\/server\/users\/new/, 'user-accounts#adding-a-user-account'],
  [/^\/server\/users\/edit/, 'user-accounts#editing-privileges'],
  [/^\/server\/users/, 'user-accounts#the-accounts-overview'],
  [/^\/server\/variables/, 'monitoring#variables'],
  [/^\/server\/export/, 'import-export#exporting-a-database'],
  [/^\/server\/import/, 'import-export#importing-files'],
  [/^\/server/, 'getting-started#the-server-home-page'],
  [/^\/db\/[^/]+\/tables\/[^/]+\/structure\/relation/, 'structure#relation-view'],
  [/^\/db\/[^/]+\/tables\/[^/]+\/structure/, 'structure#the-structure-tab'],
  [/^\/db\/[^/]+\/tables\/[^/]+\/sql/, 'sql#table-sql-helpers'],
  [/^\/db\/[^/]+\/tables\/[^/]+\/search/, 'browsing#searching-a-table'],
  [/^\/db\/[^/]+\/tables\/[^/]+\/insert/, 'browsing#inserting-rows'],
  [/^\/db\/[^/]+\/tables\/[^/]+\/export/, 'import-export#exporting-a-table'],
  [/^\/db\/[^/]+\/tables\/[^/]+\/import/, 'import-export#importing-files'],
  [/^\/db\/[^/]+\/tables\/[^/]+\/operations/, 'structure#table-operations'],
  [/^\/db\/[^/]+\/tables\/[^/]+\/triggers/, 'routines-triggers-events#triggers'],
  [/^\/db\/[^/]+\/create-view/, 'databases#views'],
  [/^\/db\/[^/]+\/designer/, 'databases#designer'],
  [/^\/db\/[^/]+\/search/, 'databases#searching-a-database'],
  [/^\/db\/[^/]+\/query/, 'databases#building-a-query'],
  [/^\/db\/[^/]+\/routines/, 'routines-triggers-events#routines'],
  [/^\/db\/[^/]+\/events/, 'routines-triggers-events#events'],
  [/^\/db\/[^/]+\/triggers/, 'routines-triggers-events#triggers'],
  [/^\/db\/[^/]+\/tables\/[^/]+/, 'browsing#the-browse-tab'],
  [/^\/db\/[^/]+\/sql/, 'sql#the-sql-editor'],
  [/^\/db\/[^/]+\/export/, 'import-export#exporting-a-database'],
  [/^\/db\/[^/]+\/import/, 'import-export#importing-files'],
  [/^\/db\/[^/]+\/operations/, 'databases#database-operations'],
  [/^\/db\/[^/]+\/create-table/, 'databases#creating-a-table'],
  [/^\/db\/[^/]+/, 'databases#the-database-structure-tab'],
];

/** Help URL for the screen at `pathname` (falls back to the Help center). */
export function helpHref(pathname: string): string {
  const hit = RULES.find(([re]) => re.test(pathname));
  return hit ? `/help/${hit[1]}` : '/help';
}
