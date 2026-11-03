import { z } from 'zod';

const identifier = z.string().min(1).max(64);

/** A cell value as sent between the row editor and the server. */
export const WireValueSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('null') }),
  z.object({ kind: z.literal('default') }), // INSERT only: let the column default / AUTO_INCREMENT apply
  z.object({ kind: z.literal('text'), text: z.string().max(16 * 1024 * 1024) }),
  z.object({ kind: z.literal('hex'), hex: z.string().max(32 * 1024 * 1024).regex(/^(?:[0-9a-f]{2})*$/i, 'Hex must be pairs of 0-9a-f') }),
]);
export type WireValue = z.infer<typeof WireValueSchema>;

/** What loadRowAction returns per column (binary over 64 KB isn't sent, only its size). */
export type LoadedValue = WireValue | { kind: 'tooLarge'; length: number };

const values = z.record(identifier, WireValueSchema);

export const RowTarget = z.object({ database: identifier, table: identifier });

export const LoadRowSchema = RowTarget.extend({ key: values });
export const InsertRowSchema = RowTarget.extend({ values });
export const UpdateRowSchema = RowTarget.extend({
  key: values,
  set: values.refine((v) => Object.keys(v).length > 0, 'Nothing to change'),
  /** Values of the changed columns as loaded; the UPDATE only applies if they're still the same. */
  original: values,
});
export const DeleteRowsSchema = RowTarget.extend({ keys: z.array(values).min(1).max(1000) });

export type InsertRow = z.infer<typeof InsertRowSchema>;
export type UpdateRow = z.infer<typeof UpdateRowSchema>;
export type DeleteRows = z.infer<typeof DeleteRowsSchema>;
