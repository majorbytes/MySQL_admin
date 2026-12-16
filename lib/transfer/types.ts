import { z } from 'zod';
import { FilterSchema } from '@/lib/explorer/types';
import { CreateTableSchema } from '@/lib/schema/create-table';
import { DELIMITERS, NULL_MARKERS } from './csv';

export const ValueTransformSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }),
  z.object({ kind: z.literal('emptyNull') }),
  z.object({ kind: z.literal('bool') }),
  z.object({ kind: z.literal('date'), order: z.enum(['YMD', 'MDY', 'DMY']) }),
  z.object({ kind: z.literal('time') }),
]);

const identifier = z.string().min(1).max(64);
const flag = (def: boolean) =>
  z.string().optional().transform((v) => (v === undefined ? def : v === '1' || v === 'true'));
const jsonOf = <T extends z.ZodType>(schema: T) =>
  z.string().max(1_000_000).optional().transform((s, ctx): z.infer<T> | undefined => {
    if (!s) return undefined;
    try {
      return schema.parse(JSON.parse(s));
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Invalid JSON parameter' });
      return z.NEVER;
    }
  });

/** Query string of GET /api/export */
export const ExportParamsSchema = z.object({
  database: identifier,
  tables: jsonOf(z.array(identifier).max(10_000)), // undefined = all tables + views
  format: z.enum(['sql', 'csv', 'json', 'xlsx']).default('sql'),
  structure: flag(true),
  data: flag(true),
  dropTable: flag(true),
  /** SQL only: triggers of the exported tables, and the database's routines / events. */
  triggers: flag(false),
  routines: flag(false),
  events: flag(false),
  gzip: flag(false),
  nullAs: z.enum(NULL_MARKERS).default('\\N'),
  delimiter: z.enum(DELIMITERS).default(','),
  bom: flag(false),
  filters: jsonOf(z.array(FilterSchema).max(10)),
});
export type ExportParams = z.infer<typeof ExportParamsSchema>;

export const ImportRunSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('sql'),
    uploadId: z.uuid(),
    database: identifier,
    stopOnError: z.boolean().default(true),
  }),
  z.object({
    kind: z.literal('csv'),
    uploadId: z.uuid(),
    database: identifier,
    table: identifier,
    delimiter: z.enum(DELIMITERS),
    hasHeader: z.boolean(),
    nullMarker: z.enum(NULL_MARKERS),
    /** one entry per CSV column: target table column, or null to skip */
    mapping: z.array(identifier.nullable()).min(1).max(4096),
    onDuplicate: z.enum(['error', 'ignore', 'replace']),
    atomic: z.boolean(),
    /** "Create a new table from this file": the table to create first (its name is `table`) */
    create: CreateTableSchema.optional(),
    /** per CSV column: how values are converted (dates, yes/no, empty → NULL) */
    transforms: z.array(ValueTransformSchema.nullable()).max(4096).optional(),
    /** drop the new table again if the import fails or is cancelled */
    dropOnFailure: z.boolean().default(true),
  }),
]);
export type ImportRun = z.infer<typeof ImportRunSchema>;
export type ImportRunInput = z.input<typeof ImportRunSchema>;

export type ImportEvent =
  | { type: 'progress'; bytesRead: number; totalBytes: number; statements: number; rows: number }
  | { type: 'error'; message: string; line?: number; sql?: string }
  | { type: 'done'; statements: number; rows: number; errors: number; elapsedMs: number; cancelled: boolean; rolledBack: boolean }
  | { type: 'heartbeat' }
  | { type: 'created'; table: string; sql: string }
  | { type: 'dropped'; table: string };
