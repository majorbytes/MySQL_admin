import 'server-only';

const allow = (process.env.ALLOWED_DB_HOSTS ?? '')
  .split(',')
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);

/** SSRF guard: a user-supplied host must not let the server dial arbitrary internal addresses. */
export function assertHostAllowed(host: string): void {
  if (allow.length === 0) {
    if (process.env.NODE_ENV === 'production') throw new Error('ALLOWED_DB_HOSTS is not configured');
    return; // permissive in dev
  }
  if (!allow.includes(host.toLowerCase())) throw new Error(`Host "${host}" is not permitted`);
}
