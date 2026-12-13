import { z } from 'zod';

/*
 * Structured schema changes. The client never sends raw DDL: it sends these ops,
 * and the server rebuilds the ALTER statement with the same pure builder the
 * preview uses (lib/schema/ddl.ts), so "what you see is what runs".
 */

export const DEFAULT_KINDS = ['none', 'null', 'value', 'expression'] as const;
export type DefaultKind = (typeof DEFAULT_KINDS)[number];

const identifier = z.string().trim().min(1, 'Required').max(64, 'Max 64 characters');
// Raw SQL fragments (type, default expression) can't break out of the ALTER statement
const noBreakout = (s: string) => !/[;`]|--|\/\*|#/.test(s);

export const ColumnDefSchema = z
  .object({
    name: identifier,
    type: z
      .string()
      .trim()
      .min(1, 'Required')
      .max(2000)
      .regex(/^[a-z][a-z0-9_ ]*(\([^;`]*\))?(\s+(unsigned|signed|zerofill))*$/i, 'Unsupported type syntax'),
    nullable: z.boolean(),
    defaultKind: z.enum(DEFAULT_KINDS),
    defaultValue: z.string().max(65_535).default(''),
    autoIncrement: z.boolean().default(false),
    onUpdate: z.string().max(40).nullable().default(null), // e.g. CURRENT_TIMESTAMP
    collation: z.string().regex(/^[a-z0-9_]+$/i).max(64).nullable().default(null),
    comment: z.string().max(1024).default(''),
  })
  .superRefine((d, ctx) => {
    if (d.defaultKind === 'expression' && (!d.defaultValue.trim() || !noBreakout(d.defaultValue))) {
      ctx.addIssue({ code: 'custom', path: ['defaultValue'], message: 'Enter a valid expression, e.g. CURRENT_TIMESTAMP' });
    }
    if (d.defaultKind === 'null' && !d.nullable) {
      ctx.addIssue({ code: 'custom', path: ['defaultKind'], message: 'A NOT NULL column cannot default to NULL' });
    }
    if (d.onUpdate && !/^(current_timestamp|now|localtimestamp)(\(\d?\))?$/i.test(d.onUpdate)) {
      ctx.addIssue({ code: 'custom', path: ['onUpdate'], message: 'Unsupported ON UPDATE value' });
    }
    if (d.autoIncrement && !/^(tiny|small|medium|big)?int(eger)?\b/i.test(d.type)) {
      ctx.addIssue({ code: 'custom', path: ['autoIncrement'], message: 'AUTO_INCREMENT needs an integer type' });
    }
  });
export type ColumnDef = z.infer<typeof ColumnDefSchema>;

export const PositionSchema = z.union([z.literal('first'), z.object({ after: identifier })]).nullable();
export type Position = z.infer<typeof PositionSchema>;

export const INDEX_KINDS = ['INDEX', 'UNIQUE', 'FULLTEXT', 'SPATIAL', 'PRIMARY'] as const;
export type IndexKind = (typeof INDEX_KINDS)[number];

export const AlterOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('addColumn'), column: ColumnDefSchema, position: PositionSchema.default(null) }),
  z.object({ op: z.literal('modifyColumn'), from: identifier, column: ColumnDefSchema, position: PositionSchema.default(null) }),
  z.object({ op: z.literal('dropColumn'), name: identifier }),
  z.object({
    op: z.literal('addIndex'),
    kind: z.enum(INDEX_KINDS),
    name: z.string().trim().max(64).default(''),
    columns: z
      .array(z.object({ name: identifier, length: z.number().int().min(1).max(3072).nullable().default(null) }))
      .min(1, 'Pick at least one column')
      .max(16),
  }),
  z.object({ op: z.literal('dropIndex'), name: identifier }),
]);
export type AlterOp = z.infer<typeof AlterOpSchema>;

export const ALGORITHMS = ['DEFAULT', 'INSTANT', 'INPLACE', 'COPY'] as const;
export const LOCKS = ['DEFAULT', 'NONE', 'SHARED', 'EXCLUSIVE'] as const;
export interface AlterOptions {
  algorithm: (typeof ALGORITHMS)[number];
  lock: (typeof LOCKS)[number];
}

export const AlterRequestSchema = z.object({
  database: identifier,
  table: identifier,
  ops: z.array(AlterOpSchema).min(1).max(100),
  algorithm: z.enum(ALGORITHMS).default('DEFAULT'),
  lock: z.enum(LOCKS).default('DEFAULT'),
});
export type AlterRequest = z.input<typeof AlterRequestSchema>;
