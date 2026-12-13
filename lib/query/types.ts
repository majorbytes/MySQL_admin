import { z } from 'zod';

export const RunQueryRequestSchema = z.object({
  queryId: z.uuid(), // client-generated so Cancel works before the first byte arrives
  sql: z.string().min(1).max(1_000_000),
  database: z.string().min(1).max(64).nullable(),
  readOnly: z.boolean().default(false),
  maxRows: z.number().int().min(1).max(50_000).default(1_000),
  timeoutMs: z.number().int().min(1_000).max(30 * 60_000).default(5 * 60_000),
  stopOnError: z.boolean().default(true),
});
export type RunQueryRequest = z.infer<typeof RunQueryRequestSchema>;

export type CellValue =
  | string
  | number
  | null
  | { $binary: true; length: number; hex: string } // first 64 bytes
  | { $text: true; length: number; preview: string }; // oversized TEXT

export interface ColumnMeta {
  name: string;
  type: string; // e.g. VAR_STRING, LONGLONG, DATETIME
  table: string | null;
  nullable: boolean;
  primaryKey: boolean;
}

export type QueryEvent =
  | { type: 'start'; queryId: string; statements: number }
  | { type: 'statement'; index: number; sql: string }
  // `set`: 0-based result set of the statement (a CALL can return several)
  | { type: 'columns'; index: number; set?: number; columns: ColumnMeta[] }
  | { type: 'rows'; index: number; set?: number; rows: CellValue[][] }
  | { type: 'resultset'; index: number; set?: number; rowCount: number; truncated: boolean; elapsedMs: number }
  | {
      type: 'ok';
      index: number;
      affectedRows: number;
      insertId: string;
      changedRows?: number;
      warningCount: number;
      info: string;
      elapsedMs: number;
    }
  | {
      type: 'error';
      index: number;
      code: string;
      errno?: number;
      sqlState?: string;
      message: string;
      elapsedMs?: number;
    }
  | { type: 'heartbeat' }
  | { type: 'end'; elapsedMs: number; cancelled: boolean };
