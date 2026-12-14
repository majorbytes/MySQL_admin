'use server';
import mysql from 'mysql2/promise';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import type { ActionResult } from '@/lib/db/types';
import { getSession } from '@/lib/auth/session';
import { baseOptions } from '@/lib/db/pool-registry';
import { listDatabases } from '@/lib/db/connection';
import { getDialect } from '@/lib/db/dialect';
import { DdlError, execDdl } from '@/lib/db/exec-ddl';
import { listEvents, listRoutines, listTriggers, showCreate } from '@/lib/explorer/programs';
import { getRelationTarget } from '@/lib/explorer/relations';
import { quoteId } from '@/lib/schema/ddl';
import {
  EventSchema, RoutineSchema, TriggerSchema, dropSql, eventAlterSql, eventCreateSql, exportSql, routineSql, triggerSql,
  type ProgramKind,
} from '@/lib/schema/programs';

type SqlResult = ActionResult<{ sql: string[]; elapsedMs: number; notice?: string }>;

const KINDS = ['PROCEDURE', 'FUNCTION', 'TRIGGER', 'EVENT'] as const;
const dbName = z.string().min(1).max(64);

function fail(e: unknown): { ok: false; error: string; code?: string } {
  if ((e as Error)?.name === 'UnauthenticatedError' || (e as DdlError)?.code === 'UNAUTHENTICATED') {
    return { ok: false, error: 'Session expired', code: 'UNAUTHENTICATED' };
  }
  if (e instanceof DdlError) return { ok: false, error: e.sql ? `${e.message}\n\nFailed statement:\n${e.sql}` : e.message, code: e.code };
  const err = e as { errno?: number; sqlMessage?: string; message?: string };
  return { ok: false, error: err.sqlMessage ? `#${err.errno} - ${err.sqlMessage}` : (err.message ?? 'Request failed') };
}

async function requireDatabase(database: string) {
  if (!(await listDatabases()).includes(database)) throw new DdlError(`Database "${database}" not found`);
}

const touch = (database: string) => revalidatePath(`/db/${encodeURIComponent(database)}`, 'layout');

/**
 * Runs DROP + CREATE (or a single statement). If the CREATE is refused after the DROP ran,
 * the original definition is put back so a typo never costs you the routine or trigger.
 */
async function runReplacing(database: string, sql: string[], restore: string | null, dryRun: boolean): Promise<SqlResult> {
  if (dryRun) return { ok: true, data: { sql, elapsedMs: 0 } };
  try {
    const r = await execDdl(database, sql);
    touch(database);
    return { ok: true, data: { sql: r.sql, elapsedMs: r.elapsedMs } };
  } catch (e) {
    if (e instanceof DdlError && restore && sql.length > 1 && e.sql === sql[sql.length - 1]) {
      try {
        await execDdl(database, [restore]);
        return { ok: false, error: `${e.message}\n\nNothing was changed: the original definition was restored.` };
      } catch (e2) {
        return {
          ok: false,
          error: `${e.message}\n\nThe original was dropped and could not be restored (${(e2 as Error).message}). Its definition was:\n\n${restore}`,
        };
      }
    }
    return fail(e);
  }
}

/* ---------------- Routines ---------------- */

export async function saveRoutineAction(
  input: { database: string; original?: { name: string; type: 'PROCEDURE' | 'FUNCTION' }; routine: z.input<typeof RoutineSchema> },
  dryRun: boolean,
): Promise<SqlResult> {
  const parsed = RoutineSchema.safeParse(input.routine);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid routine' };
  const r = parsed.data;
  try {
    const database = dbName.parse(input.database);
    await requireDatabase(database);
    const existing = await listRoutines(database);
    const create = routineSql(r);
    const { original } = input;
    if (!original) {
      if (existing.some((x) => x.type === r.type && x.name.toLowerCase() === r.name.toLowerCase())) {
        return { ok: false, error: `A ${r.type.toLowerCase()} named "${r.name}" already exists.` };
      }
      return runReplacing(database, [create], null, dryRun);
    }
    const restore = await showCreate(database, original.type, original.name);
    if (!restore) return { ok: false, error: `The ${original.type.toLowerCase()} "${original.name}" no longer exists, or you can't see its definition.` };
    const same = original.type === r.type && original.name === r.name;
    if (!same && existing.some((x) => x.type === r.type && x.name.toLowerCase() === r.name.toLowerCase())) {
      return { ok: false, error: `A ${r.type.toLowerCase()} named "${r.name}" already exists.` };
    }
    if (same && (await getDialect()) === 'mariadb') {
      return runReplacing(database, [create.replace(/^CREATE /, 'CREATE OR REPLACE ')], null, dryRun);
    }
    return runReplacing(database, [dropSql(original.type, original.name), create], restore, dryRun);
  } catch (e) {
    return fail(e);
  }
}

/* ---------------- Triggers ---------------- */

export async function saveTriggerAction(
  input: { database: string; original?: string; trigger: z.input<typeof TriggerSchema> },
  dryRun: boolean,
): Promise<SqlResult> {
  const parsed = TriggerSchema.safeParse(input.trigger);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid trigger' };
  const t = parsed.data;
  try {
    const database = dbName.parse(input.database);
    await requireDatabase(database);
    const target = await getRelationTarget(database, t.table);
    if (!target) return { ok: false, error: `Table "${t.table}" not found.` };
    const existing = await listTriggers(database);
    const create = triggerSql(t);
    const { original } = input;
    if (!original || original !== t.name) {
      if (existing.some((x) => x.name.toLowerCase() === t.name.toLowerCase())) {
        return { ok: false, error: `A trigger named "${t.name}" already exists in this database.` };
      }
    }
    if (!original) return runReplacing(database, [create], null, dryRun);
    const restore = await showCreate(database, 'TRIGGER', original);
    if (!restore) return { ok: false, error: `The trigger "${original}" no longer exists.` };
    if (original === t.name && (await getDialect()) === 'mariadb') {
      return runReplacing(database, [create.replace(/^CREATE /, 'CREATE OR REPLACE ')], null, dryRun);
    }
    return runReplacing(database, [dropSql('TRIGGER', original), create], restore, dryRun);
  } catch (e) {
    return fail(e);
  }
}

/* ---------------- Events ---------------- */

export async function saveEventAction(
  input: { database: string; original?: string; event: z.input<typeof EventSchema> },
  dryRun: boolean,
): Promise<SqlResult> {
  const parsed = EventSchema.safeParse(input.event);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'Invalid event' };
  const ev = parsed.data;
  try {
    const database = dbName.parse(input.database);
    await requireDatabase(database);
    const existing = await listEvents(database);
    const { original } = input;
    if ((!original || original !== ev.name) && existing.some((x) => x.name.toLowerCase() === ev.name.toLowerCase())) {
      return { ok: false, error: `An event named "${ev.name}" already exists.` };
    }
    if (original && !existing.some((x) => x.name === original)) return { ok: false, error: `The event "${original}" no longer exists.` };
    const sql = [original ? eventAlterSql(original, ev) : eventCreateSql(ev)];
    const res = await runReplacing(database, sql, null, dryRun);
    if (res.ok && !dryRun && ev.schedule === 'AT' && !ev.preserve) {
      const still = (await listEvents(database)).some((x) => x.name === ev.name);
      if (!still) res.data.notice = 'The event was in the past, so the server ran nothing and dropped it right away (ON COMPLETION NOT PRESERVE).';
    }
    return res;
  } catch (e) {
    return fail(e);
  }
}

export async function setEventStatusAction(input: { database: string; name: string; enable: boolean }, dryRun: boolean): Promise<SqlResult> {
  try {
    const database = dbName.parse(input.database);
    if (!(await listEvents(database)).some((x) => x.name === input.name)) return { ok: false, error: 'This event no longer exists.' };
    return runReplacing(database, [`ALTER EVENT ${quoteId(input.name)} ${input.enable ? 'ENABLE' : 'DISABLE'}`], null, dryRun);
  } catch (e) {
    return fail(e);
  }
}

export async function setEventSchedulerAction(input: { on: boolean }, dryRun: boolean): Promise<SqlResult> {
  const sql = [`SET GLOBAL event_scheduler = ${input.on ? 'ON' : 'OFF'}`];
  if (dryRun) return { ok: true, data: { sql, elapsedMs: 0 } };
  try {
    const r = await execDdl(null, sql);
    revalidatePath('/db', 'layout');
    return { ok: true, data: { sql: r.sql, elapsedMs: r.elapsedMs } };
  } catch (e) {
    return fail(e);
  }
}

/* ---------------- Shared: drop / export ---------------- */

export async function dropProgramAction(input: { database: string; kind: ProgramKind; name: string }, dryRun: boolean): Promise<SqlResult> {
  try {
    const database = dbName.parse(input.database);
    const kind = z.enum(KINDS).parse(input.kind);
    if (!(await showCreate(database, kind, input.name))) return { ok: false, error: `The ${kind.toLowerCase()} "${input.name}" no longer exists.` };
    return runReplacing(database, [dropSql(kind, input.name)], null, dryRun);
  } catch (e) {
    return fail(e);
  }
}

export async function exportProgramAction(input: { database: string; kind: ProgramKind; name: string }): Promise<ActionResult<{ sql: string }>> {
  try {
    const kind = z.enum(KINDS).parse(input.kind);
    const create = await showCreate(dbName.parse(input.database), kind, input.name);
    if (!create) return { ok: false, error: "This object doesn't exist any more, or you can't see its definition." };
    return { ok: true, data: { sql: exportSql(create) } };
  } catch (e) {
    return fail(e);
  }
}

/* ---------------- Execute ---------------- */

export interface ResultSet {
  columns: string[];
  rows: string[][];
  truncated: boolean;
}

const MAX_ROWS = 1000;
const cell = (v: unknown) =>
  v == null ? 'NULL' : Buffer.isBuffer(v) ? `0x${v.toString('hex')}` : typeof v === 'object' ? JSON.stringify(v) : String(v);

function toSet(rows: Record<string, unknown>[], fields?: { name: string }[]): ResultSet {
  const columns = fields?.map((f) => f.name) ?? Object.keys(rows[0] ?? {});
  return { columns, rows: rows.slice(0, MAX_ROWS).map((r) => columns.map((c) => cell(r[c]))), truncated: rows.length > MAX_ROWS };
}

/**
 * Runs a procedure (CALL, with OUT/INOUT parameters read back through session variables)
 * or a function (SELECT) with the values the user typed, on a dedicated connection.
 */
export async function executeRoutineAction(input: {
  database: string;
  name: string;
  type: 'PROCEDURE' | 'FUNCTION';
  args: (string | null)[];
}): Promise<ActionResult<{ sql: string[]; sets: ResultSet[]; affectedRows: number | null; elapsedMs: number }>> {
  const cfg = await getSession();
  if (!cfg) return { ok: false, error: 'Session expired', code: 'UNAUTHENTICATED' };
  let conn: mysql.Connection | undefined;
  try {
    const database = dbName.parse(input.database);
    const routine = (await listRoutines(database)).find((r) => r.name === input.name && r.type === input.type);
    if (!routine) return { ok: false, error: 'This routine no longer exists.' };
    const args = z.array(z.string().max(1_000_000).nullable()).max(100).parse(input.args);
    if (args.length !== routine.params.length) return { ok: false, error: 'Wrong number of parameter values. Refresh the page.' };

    const run: { sql: string; values: unknown[] }[] = [];
    const fn = quoteId(routine.name);
    const outs: string[] = [];
    if (routine.type === 'FUNCTION') {
      run.push({ sql: `SELECT ${fn}(${args.map(() => '?').join(', ')}) AS ${quoteId(routine.name)}`, values: args });
    } else {
      const placeholders: string[] = [];
      const values: unknown[] = [];
      routine.params.forEach((p, i) => {
        if (p.mode === 'IN') {
          placeholders.push('?');
          values.push(args[i]);
        } else {
          const v = `@p_${i + 1}`;
          if (p.mode === 'INOUT') run.push({ sql: `SET ${v} = ?`, values: [args[i]] });
          placeholders.push(v);
          outs.push(`${v} AS ${quoteId(p.name)}`);
        }
      });
      run.push({ sql: `CALL ${fn}(${placeholders.join(', ')})`, values });
      if (outs.length) run.push({ sql: `SELECT ${outs.join(', ')}`, values: [] });
    }

    conn = await mysql.createConnection({ ...baseOptions(cfg), database });
    const t0 = performance.now();
    const sets: ResultSet[] = [];
    let affectedRows: number | null = null;
    const shown: string[] = [];
    for (const step of run) {
      const text = mysql.format(step.sql, step.values as never[]);
      shown.push(text);
      const [res, fields] = await conn.query({ sql: step.sql, values: step.values, timeout: 120_000 });
      // CALL returns [set1, set2, …, OkPacket]; SELECT returns rows
      const parts = Array.isArray(res) && res.length > 0 && Array.isArray(res[0]) ? (res as unknown[]) : [res];
      parts.forEach((part, i) => {
        if (Array.isArray(part)) {
          const f = Array.isArray(fields) && Array.isArray(fields[0]) ? (fields as unknown as { name: string }[][])[i] : (fields as { name: string }[] | undefined);
          sets.push(toSet(part as Record<string, unknown>[], f ?? undefined));
        } else if (part && typeof part === 'object' && 'affectedRows' in part && step.sql.startsWith('CALL')) {
          affectedRows = Number((part as { affectedRows: number }).affectedRows);
        }
      });
    }
    return { ok: true, data: { sql: shown, sets, affectedRows, elapsedMs: Math.round(performance.now() - t0) } };
  } catch (e) {
    const err = e as { code?: string; errno?: number; sqlMessage?: string; message?: string };
    if (err.code === 'PROTOCOL_SEQUENCE_TIMEOUT') return { ok: false, error: 'The routine ran for more than 2 minutes. Squeal Admin stopped waiting; it may still be running on the server (see Status › Processes).' };
    return fail(e);
  } finally {
    await conn?.end().catch(() => conn?.destroy());
  }
}
