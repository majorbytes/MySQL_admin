import { z } from 'zod';
import { quoteId, quoteString } from './ddl';

/**
 * Client-safe definitions and SQL builders for stored routines, triggers and events.
 * The editor preview and the server build statements with these same functions.
 */

export type ProgramKind = 'PROCEDURE' | 'FUNCTION' | 'TRIGGER' | 'EVENT';

const ident = z
  .string()
  .trim()
  .min(1, 'Enter a name')
  .max(64, 'Max 64 characters');

/** Data types are typed by the user (e.g. "INT UNSIGNED", "VARCHAR(50)", "ENUM('a','b')"). */
const dataType = z
  .string()
  .trim()
  .min(1, 'Enter a data type')
  .max(400)
  .refine((s) => /^[A-Za-z][\w\s(),.'"-]*$/.test(s) && !/;|--|\/\*/.test(s), 'That doesn\'t look like a data type');

/** '' (the current user) or user@host. */
const definer = z
  .string()
  .trim()
  .max(300)
  .refine((s) => s === '' || /^[^@\s]*@[^@\s]+$/.test(s.replace(/[`']/g, '')), 'Use the form user@host, or leave empty for yourself');

export function definerClause(d: string): string {
  if (!d.trim()) return '';
  const clean = d.trim().replace(/[`']/g, '');
  const at = clean.lastIndexOf('@');
  return `DEFINER=${quoteId(clean.slice(0, at))}@${quoteId(clean.slice(at + 1))} `;
}

/* ---------------- Routines ---------------- */

export const PARAM_MODES = ['IN', 'OUT', 'INOUT'] as const;
export const DATA_ACCESS = ['CONTAINS SQL', 'NO SQL', 'READS SQL DATA', 'MODIFIES SQL DATA'] as const;
export const SECURITY = ['DEFINER', 'INVOKER'] as const;

export const RoutineSchema = z
  .object({
    name: ident,
    type: z.enum(['PROCEDURE', 'FUNCTION']),
    params: z.array(z.object({ mode: z.enum(PARAM_MODES), name: ident, type: dataType })).max(100),
    returns: z.string().trim().max(400),
    body: z.string().trim().min(1, 'Write the routine body').max(1_000_000),
    deterministic: z.boolean(),
    dataAccess: z.enum(DATA_ACCESS),
    security: z.enum(SECURITY),
    comment: z.string().max(1024),
    definer,
  })
  .superRefine((r, ctx) => {
    if (r.type === 'FUNCTION') {
      const ok = dataType.safeParse(r.returns);
      if (!ok.success) ctx.addIssue({ code: 'custom', path: ['returns'], message: 'A function needs a return type' });
    }
    const names = r.params.map((p) => p.name.toLowerCase());
    if (new Set(names).size !== names.length) ctx.addIssue({ code: 'custom', path: ['params'], message: 'Two parameters have the same name' });
  });
export type RoutineDef = z.infer<typeof RoutineSchema>;

export function routineSql(r: RoutineDef): string {
  const params = r.params
    .map((p) => `${r.type === 'PROCEDURE' ? `${p.mode} ` : ''}${quoteId(p.name)} ${p.type}`)
    .join(', ');
  const lines = [
    `CREATE ${definerClause(r.definer)}${r.type} ${quoteId(r.name)}(${params})${r.type === 'FUNCTION' ? ` RETURNS ${r.returns}` : ''}`,
    ...(r.comment ? [`    COMMENT ${quoteString(r.comment)}`] : []),
    `    ${r.deterministic ? '' : 'NOT '}DETERMINISTIC ${r.dataAccess} SQL SECURITY ${r.security}`,
    r.body,
  ];
  return lines.join('\n');
}

/* ---------------- Triggers ---------------- */

export const TIMINGS = ['BEFORE', 'AFTER'] as const;
export const TRIGGER_EVENTS = ['INSERT', 'UPDATE', 'DELETE'] as const;

export const TriggerSchema = z.object({
  name: ident,
  table: ident,
  timing: z.enum(TIMINGS),
  event: z.enum(TRIGGER_EVENTS),
  body: z.string().trim().min(1, 'Write the trigger body').max(1_000_000),
  definer,
});
export type TriggerDef = z.infer<typeof TriggerSchema>;

export const triggerSql = (t: TriggerDef) =>
  `CREATE ${definerClause(t.definer)}TRIGGER ${quoteId(t.name)} ${t.timing} ${t.event} ON ${quoteId(t.table)}\nFOR EACH ROW\n${t.body}`;

/* ---------------- Events ---------------- */

export const INTERVAL_UNITS = ['SECOND', 'MINUTE', 'HOUR', 'DAY', 'WEEK', 'MONTH', 'QUARTER', 'YEAR'] as const;
const stamp = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/, 'Use YYYY-MM-DD HH:MM:SS');
const optStamp = z.union([z.literal(''), stamp]);

export const EventSchema = z
  .object({
    name: ident,
    status: z.enum(['ENABLE', 'DISABLE']),
    schedule: z.enum(['AT', 'EVERY']),
    at: optStamp,
    every: z.coerce.number().int().min(1).max(1_000_000),
    unit: z.enum(INTERVAL_UNITS),
    starts: optStamp,
    ends: optStamp,
    preserve: z.boolean(),
    body: z.string().trim().min(1, 'Write the statement to run').max(1_000_000),
    comment: z.string().max(1024),
    definer,
  })
  .superRefine((e, ctx) => {
    if (e.schedule === 'AT' && !e.at) ctx.addIssue({ code: 'custom', path: ['at'], message: 'Choose when the event runs' });
  });
export type EventDef = z.infer<typeof EventSchema>;
export type EventInput = z.input<typeof EventSchema>;

const ts = (s: string) => quoteString(s.replace('T', ' ').length === 16 ? `${s.replace('T', ' ')}:00` : s.replace('T', ' '));

function eventClauses(e: EventDef): { schedule: string; rest: string } {
  const schedule =
    e.schedule === 'AT'
      ? `ON SCHEDULE AT ${ts(e.at)}`
      : `ON SCHEDULE EVERY ${e.every} ${e.unit}${e.starts ? ` STARTS ${ts(e.starts)}` : ''}${e.ends ? ` ENDS ${ts(e.ends)}` : ''}`;
  return { schedule, rest: `ON COMPLETION ${e.preserve ? '' : 'NOT '}PRESERVE` };
}

export function eventCreateSql(e: EventDef): string {
  const { schedule, rest } = eventClauses(e);
  return [
    `CREATE ${definerClause(e.definer)}EVENT ${quoteId(e.name)}`,
    `    ${schedule}`,
    `    ${rest}`,
    `    ${e.status}`,
    ...(e.comment ? [`    COMMENT ${quoteString(e.comment)}`] : []),
    `DO ${e.body}`,
  ].join('\n');
}

/** ALTER EVENT changes everything (including the name) in one atomic statement. */
export function eventAlterSql(original: string, e: EventDef): string {
  const { schedule, rest } = eventClauses(e);
  return [
    `ALTER ${definerClause(e.definer)}EVENT ${quoteId(original)}`,
    `    ${schedule}`,
    `    ${rest}`,
    ...(e.name !== original ? [`    RENAME TO ${quoteId(e.name)}`] : []),
    `    ${e.status}`,
    `    COMMENT ${quoteString(e.comment)}`,
    `DO ${e.body}`,
  ].join('\n');
}

/* ---------------- Shared ---------------- */

export const dropSql = (kind: ProgramKind, name: string) => `DROP ${kind} ${quoteId(name)}`;

/** Wraps a CREATE statement for a .sql file / the mysql client, as phpMyAdmin's Export does. */
export const exportSql = (create: string) => `DELIMITER $$\n${create.trim().replace(/;?\s*$/, '')}$$\nDELIMITER ;\n`;

/* ---------------- List rows (server → client) ---------------- */

export interface RoutineInfo extends Omit<RoutineDef, 'body'> {
  /** Null when the server hides the body (you aren't the definer and lack SHOW_ROUTINE / SELECT on mysql.proc). */
  body: string | null;
  created: string;
  modified: string;
}
export interface TriggerInfo extends Omit<TriggerDef, 'body'> {
  body: string;
  created: string | null;
}
export interface EventInfo extends Omit<EventDef, 'body' | 'every'> {
  body: string;
  every: number;
  lastExecuted: string | null;
  serverStatus: string;
}
