// Server › Status › Advisor: phpMyAdmin-style rules over SHOW GLOBAL STATUS and VARIABLES (pure).

export type Severity = 'warning' | 'notice';

export interface Finding {
  severity: Severity;
  issue: string;
  recommendation: string;
  /** The numbers behind it, e.g. "1.2% of 50,000 queries were slow" */
  justification: string;
  /** Variables the recommendation is about (linked to Server › Variables) */
  variables?: string[];
}

export interface AdvisorInput {
  status: Record<string, string>;
  variables: Record<string, string>;
}

interface Ctx {
  s: (name: string) => number;
  v: (name: string) => number;
  vs: (name: string) => string;
  has: (name: string) => boolean;
  hours: number;
}

interface Rule {
  id: string;
  category: 'General' | 'Queries' | 'Connections' | 'Memory and caches' | 'InnoDB' | 'Logging';
  name: string;
  applies?: (c: Ctx) => boolean;
  check: (c: Ctx) => Finding | null;
}

export interface RuleResult {
  id: string;
  category: Rule['category'];
  name: string;
  state: 'fired' | 'passed' | 'skipped';
  finding?: Finding;
}

const pct = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);
const p1 = (x: number) => `${x.toFixed(x < 10 ? 1 : 0)}%`;
const n0 = (x: number) => Math.round(x).toLocaleString('en-US');
const mib = (bytes: number) => `${(bytes / 1048576).toLocaleString('en-US', { maximumFractionDigits: 1 })} MiB`;
const on = (val: string) => /^(on|1|yes|true)$/i.test(val.trim());

export const RULES: Rule[] = [
  {
    id: 'uptime',
    category: 'General',
    name: 'Server uptime',
    check: (c) =>
      c.s('Uptime') < 86_400
        ? {
            severity: 'notice',
            issue: 'The server has been running for less than a day.',
            recommendation: 'The counters below cover only a short time. Check the Advisor again after the server has run under its normal load for a day or more.',
            justification: `Uptime is ${c.s('Uptime') < 3600 ? `${n0(c.s('Uptime') / 60)} minutes` : `${n0(c.s('Uptime') / 3600)} hour${Math.round(c.s('Uptime') / 3600) === 1 ? '' : 's'}`}.`,
          }
        : null,
  },
  {
    id: 'slow-ratio',
    category: 'Queries',
    name: 'Share of slow queries',
    applies: (c) => c.s('Questions') > 1000,
    check: (c) => {
      const r = pct(c.s('Slow_queries'), c.s('Questions'));
      return r > 5
        ? {
            severity: 'warning',
            issue: 'Many queries are slow.',
            recommendation: 'Look at the slow query log, find the statements that appear most often, and add indexes or rewrite them (EXPLAIN shows how a query runs).',
            justification: `${p1(r)} of ${n0(c.s('Questions'))} queries took longer than long_query_time (${c.v('long_query_time')} s).`,
            variables: ['long_query_time'],
          }
        : null;
    },
  },
  {
    id: 'long-query-time',
    category: 'Logging',
    name: 'long_query_time',
    applies: (c) => c.has('long_query_time'),
    check: (c) =>
      c.v('long_query_time') >= 10
        ? {
            severity: 'notice',
            issue: 'Only queries that take 10 seconds or more count as slow.',
            recommendation: 'Lower long_query_time to 1–5 seconds so the slow query log (and the Slow queries chart) catches more of the queries worth tuning.',
            justification: `long_query_time is ${c.v('long_query_time')} seconds.`,
            variables: ['long_query_time'],
          }
        : null,
  },
  {
    id: 'slow-log',
    category: 'Logging',
    name: 'Slow query log',
    applies: (c) => c.has('slow_query_log'),
    check: (c) =>
      !on(c.vs('slow_query_log'))
        ? {
            severity: 'notice',
            issue: 'The slow query log is off.',
            recommendation: 'Turn on slow_query_log to record slow statements, so you can find what to optimise. It costs very little.',
            justification: 'slow_query_log is OFF.',
            variables: ['slow_query_log'],
          }
        : null,
  },
  {
    id: 'general-log',
    category: 'Logging',
    name: 'General query log',
    applies: (c) => c.has('general_log'),
    check: (c) =>
      on(c.vs('general_log'))
        ? {
            severity: 'warning',
            issue: 'The general query log is on.',
            recommendation: 'It writes every statement to disk, which slows the server and fills the disk. Turn general_log off unless you are debugging.',
            justification: 'general_log is ON.',
            variables: ['general_log'],
          }
        : null,
  },
  {
    id: 'full-joins',
    category: 'Queries',
    name: 'Joins without indexes',
    check: (c) => {
      const perHour = (c.s('Select_full_join') + c.s('Select_range_check')) / c.hours;
      return perHour > 250
        ? {
            severity: 'warning',
            issue: 'Many joins don\'t use an index.',
            recommendation: 'Add indexes on the columns used to join tables (usually the foreign key columns). Raising join_buffer_size only helps a little.',
            justification: `${n0(perHour)} joins per hour scanned a whole table (Select_full_join + Select_range_check).`,
            variables: ['join_buffer_size'],
          }
        : null;
    },
  },
  {
    id: 'table-scans',
    category: 'Queries',
    name: 'Rows read by full table scans',
    check: (c) => {
      const scan = c.s('Handler_read_rnd') + c.s('Handler_read_rnd_next');
      const all = scan + c.s('Handler_read_first') + c.s('Handler_read_key') + c.s('Handler_read_next') + c.s('Handler_read_prev');
      if (all < 100_000) return null;
      const r = pct(scan, all);
      return r > 60
        ? {
            severity: 'notice',
            issue: 'Most rows are read by scanning whole tables.',
            recommendation: 'Queries are not using indexes for their WHERE or ORDER BY. Find them in the slow query log (log_queries_not_using_indexes helps) and add indexes.',
            justification: `${p1(r)} of ${n0(all)} row reads were sequential scans (Handler_read_rnd*).`,
          }
        : null;
    },
  },
  {
    id: 'sort-merge',
    category: 'Memory and caches',
    name: 'Sorts that spill to disk',
    check: (c) => {
      const sorts = c.s('Sort_scan') + c.s('Sort_range');
      if (sorts < 1000) return null;
      const r = pct(c.s('Sort_merge_passes'), sorts);
      return r > 10
        ? {
            severity: 'notice',
            issue: 'Many sorts need merge passes on disk.',
            recommendation: 'Add indexes that match the ORDER BY of frequent queries, or raise sort_buffer_size a little (it is allocated per connection, so keep it modest).',
            justification: `${n0(c.s('Sort_merge_passes'))} merge passes for ${n0(sorts)} sorts (${p1(r)}); sort_buffer_size is ${mib(c.v('sort_buffer_size'))}.`,
            variables: ['sort_buffer_size'],
          }
        : null;
    },
  },
  {
    id: 'tmp-disk',
    category: 'Memory and caches',
    name: 'Temporary tables on disk',
    check: (c) => {
      if (c.s('Created_tmp_tables') < 100) return null;
      const r = pct(c.s('Created_tmp_disk_tables'), c.s('Created_tmp_tables'));
      return r > 25
        ? {
            severity: 'warning',
            issue: 'Many temporary tables are written to disk.',
            recommendation: 'Raise tmp_table_size and max_heap_table_size together (the smaller one is the limit). Queries that use TEXT/BLOB columns in GROUP BY or DISTINCT always go to disk; avoid selecting those columns there.',
            justification: `${p1(r)} of ${n0(c.s('Created_tmp_tables'))} temporary tables were created on disk; tmp_table_size is ${mib(c.v('tmp_table_size'))}, max_heap_table_size ${mib(c.v('max_heap_table_size'))}.`,
            variables: ['tmp_table_size', 'max_heap_table_size'],
          }
        : null;
    },
  },
  {
    id: 'tmp-size-mismatch',
    category: 'Memory and caches',
    name: 'tmp_table_size and max_heap_table_size',
    applies: (c) => c.has('tmp_table_size') && c.has('max_heap_table_size'),
    check: (c) =>
      c.v('tmp_table_size') !== c.v('max_heap_table_size')
        ? {
            severity: 'notice',
            issue: 'tmp_table_size and max_heap_table_size differ.',
            recommendation: 'In-memory temporary tables are limited by the smaller of the two, so the larger setting is partly wasted. Set them to the same value.',
            justification: `tmp_table_size is ${mib(c.v('tmp_table_size'))}, max_heap_table_size is ${mib(c.v('max_heap_table_size'))}.`,
            variables: ['tmp_table_size', 'max_heap_table_size'],
          }
        : null,
  },
  {
    id: 'table-cache',
    category: 'Memory and caches',
    name: 'Table cache',
    applies: (c) => c.has('table_open_cache'),
    check: (c) => {
      const perHour = c.s('Opened_tables') / c.hours;
      const full = c.s('Open_tables') >= c.v('table_open_cache') * 0.95;
      return full && perHour > 10
        ? {
            severity: 'warning',
            issue: 'The table cache is full and tables are opened again and again.',
            recommendation: 'Raise table_open_cache (check that open_files_limit allows it).',
            justification: `${n0(c.s('Open_tables'))} of ${n0(c.v('table_open_cache'))} cache entries are in use, and ${n0(perHour)} tables are opened per hour.`,
            variables: ['table_open_cache', 'open_files_limit'],
          }
        : null;
    },
  },
  {
    id: 'thread-cache',
    category: 'Connections',
    name: 'Thread cache',
    applies: (c) => c.has('thread_cache_size') && c.s('Connections') > 1000,
    check: (c) => {
      const r = pct(c.s('Threads_created'), c.s('Connections'));
      return r > 5
        ? {
            severity: 'notice',
            issue: 'A new thread is created for many connections.',
            recommendation: 'Raise thread_cache_size so threads are reused; it makes connecting faster for applications that open many short connections.',
            justification: `${n0(c.s('Threads_created'))} threads were created for ${n0(c.s('Connections'))} connections (${p1(r)}); thread_cache_size is ${c.vs('thread_cache_size')}.`,
            variables: ['thread_cache_size'],
          }
        : null;
    },
  },
  {
    id: 'max-connections',
    category: 'Connections',
    name: 'Connection limit',
    applies: (c) => c.has('max_connections'),
    check: (c) => {
      const r = pct(c.s('Max_used_connections'), c.v('max_connections'));
      return r > 80
        ? {
            severity: 'warning',
            issue: 'The server came close to its connection limit.',
            recommendation: 'Raise max_connections, or reduce connections from the applications (connection pools, closing idle connections). Each connection uses memory.',
            justification: `At most ${n0(c.s('Max_used_connections'))} of ${n0(c.v('max_connections'))} allowed connections were used at once (${p1(r)}).`,
            variables: ['max_connections'],
          }
        : null;
    },
  },
  {
    id: 'aborted-connects',
    category: 'Connections',
    name: 'Failed connection attempts',
    applies: (c) => c.s('Connections') > 100,
    check: (c) => {
      const r = pct(c.s('Aborted_connects'), c.s('Connections'));
      return r > 1
        ? {
            severity: 'warning',
            issue: 'Many connection attempts fail.',
            recommendation: 'Usually wrong passwords, unknown hosts or clients that time out while connecting. Check the error log; repeated failures from one host can also be an attack.',
            justification: `${n0(c.s('Aborted_connects'))} of ${n0(c.s('Connections'))} connection attempts failed (${p1(r)}).`,
          }
        : null;
    },
  },
  {
    id: 'aborted-clients',
    category: 'Connections',
    name: 'Connections closed without a proper exit',
    applies: (c) => c.s('Connections') > 100,
    check: (c) => {
      const r = pct(c.s('Aborted_clients'), c.s('Connections'));
      return r > 2
        ? {
            severity: 'notice',
            issue: 'Many clients disconnect without closing the connection.',
            recommendation: 'Applications should close their connections. Connections idle longer than wait_timeout are also counted here.',
            justification: `${n0(c.s('Aborted_clients'))} of ${n0(c.s('Connections'))} connections were aborted (${p1(r)}); wait_timeout is ${c.vs('wait_timeout')} s.`,
            variables: ['wait_timeout'],
          }
        : null;
    },
  },
  {
    id: 'innodb-buffer-pool',
    category: 'InnoDB',
    name: 'InnoDB buffer pool hit rate',
    applies: (c) => c.s('Innodb_buffer_pool_read_requests') > 10_000,
    check: (c) => {
      const r = pct(c.s('Innodb_buffer_pool_reads'), c.s('Innodb_buffer_pool_read_requests'));
      return r > 1
        ? {
            severity: 'warning',
            issue: 'InnoDB often reads pages from disk instead of memory.',
            recommendation: 'Raise innodb_buffer_pool_size. On a dedicated database server it is usually 50–75% of the RAM.',
            justification: `${p1(r)} of ${n0(c.s('Innodb_buffer_pool_read_requests'))} page reads went to disk; innodb_buffer_pool_size is ${mib(c.v('innodb_buffer_pool_size'))}.`,
            variables: ['innodb_buffer_pool_size'],
          }
        : null;
    },
  },
  {
    id: 'innodb-log-waits',
    category: 'InnoDB',
    name: 'InnoDB log buffer',
    applies: (c) => c.has('innodb_log_buffer_size'),
    check: (c) =>
      c.s('Innodb_log_waits') > 0
        ? {
            severity: 'notice',
            issue: 'Transactions had to wait for the InnoDB log buffer to be flushed.',
            recommendation: 'Raise innodb_log_buffer_size (for example to 32–64 MiB) if you have large transactions.',
            justification: `Innodb_log_waits is ${n0(c.s('Innodb_log_waits'))}; innodb_log_buffer_size is ${mib(c.v('innodb_log_buffer_size'))}.`,
            variables: ['innodb_log_buffer_size'],
          }
        : null,
  },
  {
    id: 'innodb-flush',
    category: 'InnoDB',
    name: 'Transaction durability',
    applies: (c) => c.has('innodb_flush_log_at_trx_commit'),
    check: (c) =>
      c.v('innodb_flush_log_at_trx_commit') !== 1
        ? {
            severity: 'notice',
            issue: 'Committed transactions are not flushed to disk at every commit.',
            recommendation: 'This is faster, but up to a second of transactions can be lost if the server or OS crashes. Use 1 unless that loss is acceptable.',
            justification: `innodb_flush_log_at_trx_commit is ${c.vs('innodb_flush_log_at_trx_commit')}.`,
            variables: ['innodb_flush_log_at_trx_commit'],
          }
        : null,
  },
  {
    id: 'binlog-cache',
    category: 'Memory and caches',
    name: 'Binary log cache',
    applies: (c) => c.s('Binlog_cache_use') > 100,
    check: (c) => {
      const r = pct(c.s('Binlog_cache_disk_use'), c.s('Binlog_cache_use'));
      return r > 10
        ? {
            severity: 'notice',
            issue: 'Many transactions don\'t fit the binary log cache and use a temporary file.',
            recommendation: 'Raise binlog_cache_size.',
            justification: `${p1(r)} of ${n0(c.s('Binlog_cache_use'))} transactions used the disk; binlog_cache_size is ${mib(c.v('binlog_cache_size'))}.`,
            variables: ['binlog_cache_size'],
          }
        : null;
    },
  },
  {
    id: 'key-buffer',
    category: 'Memory and caches',
    name: 'MyISAM key cache',
    applies: (c) => c.s('Key_read_requests') > 10_000,
    check: (c) => {
      const r = pct(c.s('Key_reads'), c.s('Key_read_requests'));
      return r > 1
        ? {
            severity: 'notice',
            issue: 'MyISAM index blocks are often read from disk.',
            recommendation: 'Raise key_buffer_size, or convert the MyISAM tables to InnoDB.',
            justification: `${p1(r)} of ${n0(c.s('Key_read_requests'))} key reads went to disk; key_buffer_size is ${mib(c.v('key_buffer_size'))}.`,
            variables: ['key_buffer_size'],
          }
        : null;
    },
  },
  {
    id: 'table-locks',
    category: 'Queries',
    name: 'Table lock waits',
    applies: (c) => c.s('Table_locks_immediate') > 1000,
    check: (c) => {
      const r = pct(c.s('Table_locks_waited'), c.s('Table_locks_immediate') + c.s('Table_locks_waited'));
      return r > 1
        ? {
            severity: 'notice',
            issue: 'Queries often wait for table locks.',
            recommendation: 'Table locks come mostly from MyISAM (and LOCK TABLES). Convert busy tables to InnoDB, which locks rows instead.',
            justification: `${p1(r)} of table lock requests had to wait (Table_locks_waited ${n0(c.s('Table_locks_waited'))}).`,
          }
        : null;
    },
  },
  {
    id: 'query-cache-hits',
    category: 'Memory and caches',
    name: 'Query cache efficiency',
    applies: (c) => c.has('query_cache_type') && !/^(off|0)$/i.test(c.vs('query_cache_type')) && c.v('query_cache_size') > 0 && c.s('Com_select') > 1000,
    check: (c) => {
      const r = pct(c.s('Qcache_hits'), c.s('Qcache_hits') + c.s('Com_select'));
      return r < 20
        ? {
            severity: 'notice',
            issue: 'The query cache is rarely used.',
            recommendation: 'With few hits the query cache only adds locking overhead. Consider turning it off (query_cache_type = OFF, query_cache_size = 0).',
            justification: `Only ${p1(r)} of SELECTs were answered from the query cache.`,
            variables: ['query_cache_type', 'query_cache_size'],
          }
        : null;
    },
  },
  {
    id: 'max-packet',
    category: 'General',
    name: 'max_allowed_packet',
    applies: (c) => c.has('max_allowed_packet'),
    check: (c) =>
      c.v('max_allowed_packet') < 16 * 1048576
        ? {
            severity: 'notice',
            issue: 'max_allowed_packet is small.',
            recommendation: 'Large rows, BLOBs and multi-row INSERTs from imports can fail with "Packet too large". 64 MiB is a common setting.',
            justification: `max_allowed_packet is ${mib(c.v('max_allowed_packet'))}.`,
            variables: ['max_allowed_packet'],
          }
        : null,
  },
];

export function runAdvisor({ status, variables }: AdvisorInput): RuleResult[] {
  const lower = (r: Record<string, string>) => new Map(Object.entries(r).map(([k, v]) => [k.toLowerCase(), v]));
  const st = lower(status);
  const vr = lower(variables);
  const num = (x: string | undefined) => {
    const n = Number(x);
    return Number.isFinite(n) ? n : 0;
  };
  const ctx: Ctx = {
    s: (n) => num(st.get(n.toLowerCase())),
    v: (n) => num(vr.get(n.toLowerCase())),
    vs: (n) => vr.get(n.toLowerCase()) ?? '',
    has: (n) => vr.has(n.toLowerCase()),
    hours: Math.max(num(st.get('uptime')) / 3600, 1 / 60),
  };
  return RULES.map((r) => {
    if (r.applies && !r.applies(ctx)) return { id: r.id, category: r.category, name: r.name, state: 'skipped' };
    const finding = r.check(ctx);
    return finding
      ? { id: r.id, category: r.category, name: r.name, state: 'fired', finding }
      : { id: r.id, category: r.category, name: r.name, state: 'passed' };
  });
}
