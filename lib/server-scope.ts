/**
 * Browser-side data (Recent tables, query history, drafts) is kept per database server, so switching
 * servers doesn't mix them up. The app shell sets the scope while it renders, before any child uses it.
 */
let scope = '';

export function setServerScope(s: string) {
  scope = s;
}

/** `base` + the current server, e.g. "dbx:recent-tables@admin@db1:3306". */
export const scoped = (base: string) => (scope ? `${base}@${scope}` : base);
