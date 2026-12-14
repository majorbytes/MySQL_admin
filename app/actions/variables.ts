'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/lib/db/types';
import { DdlError, execDdl } from '@/lib/db/exec-ddl';
import { listVariables } from '@/lib/server/variables';
import { VARIABLE_NAME, setVariableSql, variableLiteral } from '@/lib/server/variables-shared';

const Schema = z.object({
  name: z.string().regex(VARIABLE_NAME),
  value: z.string().max(10_000),
  useDefault: z.boolean(),
  persist: z.boolean(),
});

/** SET GLOBAL (or MySQL 8's SET PERSIST) for one variable; the name must be one the server lists. */
export async function setVariableAction(input: z.input<typeof Schema>, dryRun: boolean): Promise<ActionResult<{ sql: string[]; value: string }>> {
  const parsed = Schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'Invalid variable' };
  const d = parsed.data;
  try {
    const { rows, persist } = await listVariables();
    const row = rows.find((r) => r.name.toLowerCase() === d.name.toLowerCase());
    if (!row) return { ok: false, error: `The server has no global variable "${d.name}".` };
    if (row.readOnly) return { ok: false, error: `${row.name} is read-only: set it in the server's configuration file and restart the server.` };
    if (d.persist && !persist) return { ok: false, error: 'SET PERSIST needs MySQL 8 or later.' };
    const lit = variableLiteral(row, d.value, d.useDefault);
    if ('error' in lit) return { ok: false, error: lit.error };
    const sql = [setVariableSql(row.name, lit.sql, d.persist)];
    if (dryRun) return { ok: true, data: { sql, value: row.value } };
    await execDdl(null, sql);
    const after = (await listVariables()).rows.find((r) => r.name === row.name)?.value ?? '';
    revalidatePath('/server/variables');
    return { ok: true, data: { sql, value: after } };
  } catch (e) {
    const msg = e instanceof DdlError ? e.message : (e as Error).message;
    if (/#1227|#1238|#1229|#1231|#1232|#1621/.test(msg)) {
      const hint = /#1227/.test(msg)
        ? ' Setting global variables needs the SUPER privilege (MariaDB) or SYSTEM_VARIABLES_ADMIN (MySQL 8).'
        : /#1238|#1621/.test(msg)
          ? ' This variable can only be set in the server configuration file (or at startup).'
          : '';
      return { ok: false, error: msg + hint };
    }
    return { ok: false, error: msg };
  }
}
