import 'server-only';
import { presetHosts } from '@/lib/servers';

const allow = (process.env.ALLOWED_DB_HOSTS ?? '')
  .split(',')
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);
// Hosts the administrator listed in DB_SERVERS are allowed too
const allowed = () => [...allow, ...presetHosts()];

/** SSRF guard: a user-supplied host must not let the server dial arbitrary internal addresses. */
export function assertHostAllowed(host: string): void {
  if (allowed().length === 0) {
    if (process.env.NODE_ENV === 'production') throw new Error('ALLOWED_DB_HOSTS is not configured');
    return; // permissive in dev
  }
  if (!allowed().includes(host.toLowerCase())) throw new Error(`Host "${host}" is not permitted`);
}
