import { z } from 'zod';

const checkbox = z.preprocess((v) => v === true || v === 'true' || v === 'on', z.boolean());

export const ConnectionConfigSchema = z.object({
  host: z.string().trim().min(1, 'Host is required').max(255),
  port: z.coerce.number().int().min(1).max(65535).default(3306),
  user: z.string().min(1, 'User is required').max(128),
  password: z.string().max(1024).default(''),
  ssl: checkbox.default(false),
});
export type ConnectionConfig = z.infer<typeof ConnectionConfigSchema>;

/** One signed-in server inside the session cookie. */
export interface SessionEntry {
  cfg: ConnectionConfig;
  exp: number; // epoch ms
}

/** v2: several servers at once (switch without signing in again); v1 cookies are read as one entry. */
export interface SessionPayload {
  v: 2;
  list: SessionEntry[];
  active: number;
}

/** What the UI may know about a signed-in server: never the password. */
export interface SessionInfo {
  id: string;
  host: string;
  port: number;
  user: string;
  ssl: boolean;
  active: boolean;
}

export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string; fieldErrors?: Record<string, string[] | undefined> };

export const SYSTEM_SCHEMAS = new Set(['information_schema', 'performance_schema', 'mysql', 'sys']);
