import 'server-only';

/**
 * Servers the administrator lists in DB_SERVERS, shown on the sign-in page (like phpMyAdmin's
 * $cfg['Servers']). Format: comma-separated `Label=host[:port][+tls]`, for example
 *   DB_SERVERS=Production=db1.example.com+tls,Reporting=10.0.0.5:3307
 * Their hosts are allowed even if missing from ALLOWED_DB_HOSTS.
 */
export interface ServerPreset {
  id: string;
  label: string;
  host: string;
  port: number;
  ssl: boolean;
}

function parse(raw: string): ServerPreset[] {
  const out: ServerPreset[] = [];
  for (const part of raw.split(',')) {
    const m = /^\s*([^=]+?)\s*=\s*([^:+\s]+)(?::(\d{1,5}))?(\+tls)?\s*$/i.exec(part);
    if (!m) {
      if (part.trim()) console.warn(`[DB_SERVERS] ignoring "${part.trim()}" (expected Label=host[:port][+tls])`);
      continue;
    }
    const port = m[3] ? Number(m[3]) : 3306;
    if (port < 1 || port > 65535) continue;
    out.push({ id: `p${out.length}`, label: m[1].slice(0, 60), host: m[2], port, ssl: !!m[4] });
  }
  return out;
}

const presets = parse(process.env.DB_SERVERS ?? '');

export const listServerPresets = (): ServerPreset[] => presets;
export const presetHosts = (): string[] => presets.map((p) => p.host.toLowerCase());
