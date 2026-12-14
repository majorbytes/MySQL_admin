import 'server-only';
import type { RowDataPacket } from 'mysql2/promise';
import { withConnection } from '@/lib/db/connection';
import type { VariableRow } from './variables-shared';

const str = (v: unknown) => (v == null ? '' : Buffer.isBuffer(v) ? v.toString('utf8') : String(v));
const listOf = (v: unknown) => (v == null ? null : str(v).split(',').filter(Boolean));

/**
 * Global variables plus what each one accepts: MariaDB describes every variable in
 * information_schema.SYSTEM_VARIABLES (type, read-only, allowed values, range, comment); MySQL 8
 * gives ranges and where the value came from in performance_schema.variables_info.
 */
export async function listVariables(): Promise<{ rows: VariableRow[]; canSet: boolean; persist: boolean }> {
  return withConnection(null, async (c) => {
    const [vals] = await c.query<RowDataPacket[]>('SHOW GLOBAL VARIABLES');
    const meta = new Map<string, Partial<VariableRow>>();
    try {
      const [m] = await c.query<RowDataPacket[]>(
        'SELECT VARIABLE_NAME AS n, VARIABLE_TYPE AS t, READ_ONLY AS ro, ENUM_VALUE_LIST AS e, NUMERIC_MIN_VALUE AS mn, NUMERIC_MAX_VALUE AS mx, VARIABLE_COMMENT AS cm FROM information_schema.SYSTEM_VARIABLES',
      );
      for (const r of m) {
        meta.set(str(r.n).toLowerCase(), {
          type: str(r.t).toUpperCase(), readOnly: str(r.ro) === 'YES', values: listOf(r.e),
          min: r.mn == null ? null : str(r.mn), max: r.mx == null ? null : str(r.mx), comment: str(r.cm),
        });
      }
    } catch {
      try {
        const [m] = await c.query<RowDataPacket[]>('SELECT VARIABLE_NAME AS n, MIN_VALUE AS mn, MAX_VALUE AS mx, VARIABLE_SOURCE AS src FROM performance_schema.variables_info');
        for (const r of m) {
          const mn = str(r.mn);
          const mx = str(r.mx);
          meta.set(str(r.n).toLowerCase(), {
            min: mn && !(mn === '0' && mx === '0') ? mn : null, max: mx && mx !== '0' ? mx : null, source: str(r.src),
          });
        }
      } catch {
        /* no metadata: values are still editable, the server validates them */
      }
    }

    // Who may SET GLOBAL: SUPER (MariaDB, MySQL 5.7) or SYSTEM_VARIABLES_ADMIN (MySQL 8)
    let canSet = true;
    try {
      const [[me]] = await c.query<RowDataPacket[]>('SELECT CURRENT_USER() AS u');
      const u = str(me?.u);
      const at = u.lastIndexOf('@');
      const grantee = `'${u.slice(0, at)}'@'${u.slice(at + 1)}'`;
      const [p] = await c.query<RowDataPacket[]>(
        "SELECT 1 FROM information_schema.USER_PRIVILEGES WHERE GRANTEE = ? AND PRIVILEGE_TYPE IN ('SUPER', 'SYSTEM_VARIABLES_ADMIN') LIMIT 1",
        [grantee],
      );
      canSet = p.length > 0;
    } catch {
      /* unknown: let the server decide */
    }
    const [[v]] = await c.query<RowDataPacket[]>('SELECT VERSION() AS v');
    const version = str(v?.v);
    const persist = !/mariadb/i.test(version) && Number(version.split('.')[0]) >= 8;

    const rows = vals
      .map((r) => {
        const name = str(r.Variable_name);
        return { name, value: str(r.Value), ...meta.get(name.toLowerCase()) } as VariableRow;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    return { rows, canSet, persist };
  });
}
