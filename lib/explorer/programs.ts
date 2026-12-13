import 'server-only';
import type { RowDataPacket } from 'mysql2/promise';
import { withConnection } from '@/lib/db/connection';
import { quoteId } from '@/lib/schema/ddl';
import type { EventInfo, ProgramKind, RoutineInfo, TriggerInfo } from '@/lib/schema/programs';
import { DATA_ACCESS, INTERVAL_UNITS, PARAM_MODES } from '@/lib/schema/programs';

const str = (v: unknown) => (v == null ? '' : Buffer.isBuffer(v) ? v.toString('utf8') : String(v));
const strOrNull = (v: unknown) => (v == null ? null : str(v));
const fmt = (col: string) => `DATE_FORMAT(${col}, '%Y-%m-%d %H:%i:%s')`;
/** 'user@host' from the server's `user`@`host` / user@host. */
const definerText = (v: unknown) => str(v).replace(/`/g, '');

export async function listRoutines(database: string): Promise<RoutineInfo[]> {
  return withConnection(null, async (c) => {
    const [rows] = await c.query<RowDataPacket[]>(
      `SELECT ROUTINE_NAME AS name, ROUTINE_TYPE AS type, DTD_IDENTIFIER AS returns, ROUTINE_DEFINITION AS body,
              IS_DETERMINISTIC AS det, SQL_DATA_ACCESS AS access, SECURITY_TYPE AS security, ROUTINE_COMMENT AS comment,
              DEFINER AS definer, ${fmt('CREATED')} AS created, ${fmt('LAST_ALTERED')} AS modified
       FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = ? ORDER BY ROUTINE_TYPE DESC, ROUTINE_NAME`,
      [database],
    );
    const [params] = await c.query<RowDataPacket[]>(
      `SELECT SPECIFIC_NAME AS routine, ROUTINE_TYPE AS type, PARAMETER_MODE AS mode, PARAMETER_NAME AS name, DTD_IDENTIFIER AS dtype
       FROM information_schema.PARAMETERS WHERE SPECIFIC_SCHEMA = ? AND ORDINAL_POSITION > 0 ORDER BY SPECIFIC_NAME, ORDINAL_POSITION`,
      [database],
    );
    return rows.map((r) => {
      const type = str(r.type) === 'FUNCTION' ? 'FUNCTION' : 'PROCEDURE';
      const access = str(r.access).toUpperCase();
      return {
        name: str(r.name),
        type,
        params: params
          .filter((p) => str(p.routine) === str(r.name) && str(p.type) === type)
          .map((p) => ({
            mode: (PARAM_MODES as readonly string[]).includes(str(p.mode)) ? (str(p.mode) as (typeof PARAM_MODES)[number]) : 'IN',
            name: str(p.name),
            type: str(p.dtype),
          })),
        returns: type === 'FUNCTION' ? str(r.returns) : '',
        body: strOrNull(r.body),
        deterministic: str(r.det) === 'YES',
        dataAccess: (DATA_ACCESS as readonly string[]).includes(access) ? (access as (typeof DATA_ACCESS)[number]) : 'CONTAINS SQL',
        security: str(r.security) === 'INVOKER' ? 'INVOKER' : 'DEFINER',
        comment: str(r.comment),
        definer: definerText(r.definer),
        created: str(r.created),
        modified: str(r.modified),
      } satisfies RoutineInfo;
    });
  });
}

export async function listTriggers(database: string, table?: string): Promise<TriggerInfo[]> {
  return withConnection(null, async (c) => {
    const [rows] = await c.query<RowDataPacket[]>(
      `SELECT TRIGGER_NAME AS name, EVENT_OBJECT_TABLE AS tbl, ACTION_TIMING AS timing, EVENT_MANIPULATION AS event,
              ACTION_STATEMENT AS body, DEFINER AS definer, ${fmt('CREATED')} AS created
       FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ? ${table ? 'AND EVENT_OBJECT_TABLE = ?' : ''}
       ORDER BY EVENT_OBJECT_TABLE, ACTION_TIMING, EVENT_MANIPULATION, ACTION_ORDER`,
      table ? [database, table] : [database],
    );
    return rows.map((r) => ({
      name: str(r.name),
      table: str(r.tbl),
      timing: str(r.timing) === 'AFTER' ? 'AFTER' : 'BEFORE',
      event: (['INSERT', 'UPDATE', 'DELETE'] as const).find((e) => e === str(r.event)) ?? 'INSERT',
      body: str(r.body),
      definer: definerText(r.definer),
      created: strOrNull(r.created),
    }));
  });
}

export async function listEvents(database: string): Promise<EventInfo[]> {
  return withConnection(null, async (c) => {
    const [rows] = await c.query<RowDataPacket[]>(
      `SELECT EVENT_NAME AS name, STATUS AS status, EVENT_TYPE AS type, ${fmt('EXECUTE_AT')} AS at, INTERVAL_VALUE AS every,
              INTERVAL_FIELD AS unit, ${fmt('STARTS')} AS starts, ${fmt('ENDS')} AS ends, ON_COMPLETION AS completion,
              EVENT_DEFINITION AS body, EVENT_COMMENT AS comment, DEFINER AS definer, ${fmt('LAST_EXECUTED')} AS last
       FROM information_schema.EVENTS WHERE EVENT_SCHEMA = ? ORDER BY EVENT_NAME`,
      [database],
    );
    return rows.map((r) => {
      const unit = str(r.unit).toUpperCase();
      return {
        name: str(r.name),
        status: str(r.status) === 'ENABLED' ? 'ENABLE' : 'DISABLE',
        serverStatus: str(r.status),
        schedule: str(r.type) === 'ONE TIME' ? 'AT' : 'EVERY',
        at: str(r.at),
        every: Number(str(r.every).replace(/'/g, '')) || 1,
        unit: (INTERVAL_UNITS as readonly string[]).includes(unit) ? (unit as (typeof INTERVAL_UNITS)[number]) : 'DAY',
        starts: str(r.starts),
        ends: str(r.ends),
        preserve: str(r.completion) === 'PRESERVE',
        body: str(r.body),
        comment: str(r.comment),
        definer: definerText(r.definer),
        lastExecuted: strOrNull(r.last),
      } satisfies EventInfo;
    });
  });
}

export async function getEventScheduler(): Promise<string> {
  return withConnection(null, async (c) => {
    const [[r]] = await c.query<RowDataPacket[]>('SELECT @@GLOBAL.event_scheduler AS v');
    return str(r?.v).toUpperCase();
  });
}

const CREATE_COLUMN: Record<ProgramKind, string> = {
  PROCEDURE: 'Create Procedure',
  FUNCTION: 'Create Function',
  TRIGGER: 'SQL Original Statement',
  EVENT: 'Create Event',
};

/** The server's own CREATE statement (null if it doesn't exist or is hidden from you). */
export async function showCreate(database: string, kind: ProgramKind, name: string): Promise<string | null> {
  return withConnection(null, async (c) => {
    try {
      const [[r]] = await c.query<RowDataPacket[]>(`SHOW CREATE ${kind} ${quoteId(database)}.${quoteId(name)}`);
      const v = r?.[CREATE_COLUMN[kind]];
      return v == null ? null : str(v);
    } catch {
      return null;
    }
  });
}

/** An existing view's definition, for the Edit view form. */
export async function getViewDefinition(database: string, name: string) {
  return withConnection(null, async (c) => {
    const [[r]] = await c.query<RowDataPacket[]>(
      'SELECT VIEW_DEFINITION AS body, CHECK_OPTION AS chk, SECURITY_TYPE AS sec, DEFINER AS definer FROM information_schema.VIEWS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?',
      [database, name],
    );
    if (!r) return null;
    let algorithm: 'UNDEFINED' | 'MERGE' | 'TEMPTABLE' = 'UNDEFINED';
    try {
      const [[s]] = await c.query<RowDataPacket[]>(`SHOW CREATE VIEW ${quoteId(database)}.${quoteId(name)}`);
      const m = /ALGORITHM=(UNDEFINED|MERGE|TEMPTABLE)/i.exec(str(s?.['Create View']));
      if (m) algorithm = m[1].toUpperCase() as typeof algorithm;
    } catch {
      /* keep UNDEFINED */
    }
    const chk = str(r.chk).toUpperCase();
    return {
      name,
      orReplace: true,
      algorithm,
      definer: definerText(r.definer),
      security: str(r.sec) === 'INVOKER' ? ('INVOKER' as const) : ('DEFINER' as const),
      columns: '',
      select: str(r.body),
      checkOption: chk === 'CASCADED' || chk === 'LOCAL' ? (chk as 'CASCADED' | 'LOCAL') : ('NONE' as const),
    };
  });
}
