// Database › Import › "Create a new table from this file": works out a column definition for each CSV
// column from its values. Pure (runs on the server while streaming, and its types are shared with the UI).

export type DateOrder = 'YMD' | 'MDY' | 'DMY';

/** How a CSV value is converted before it is inserted (parallel to the CSV columns). */
export type ValueTransform =
  | { kind: 'none' } // as written; an empty cell stays an empty string
  | { kind: 'emptyNull' } // empty cell → NULL, else as written
  | { kind: 'bool' } // yes/no/true/false/y/n/t/f/on/off → 1/0, empty → NULL
  | { kind: 'date'; order: DateOrder } // any supported date or date-time layout → 'YYYY-MM-DD[ HH:MM:SS[.ffffff]]'
  | { kind: 'time' }; // H:MM[:SS] → HH:MM:SS

export interface ColumnStats {
  values: number; // non-empty
  empty: number;
  maxLength: number; // characters
  examples: string[];
  min: string | null; // for numbers and dates, as written
  max: string | null;
  unique: boolean | null; // null = too many values to tell
}

export interface InferredColumn {
  /** Header text (or "Column N") */
  header: string;
  /** Suggested SQL column name */
  name: string;
  /** Suggested SQL type, e.g. INT UNSIGNED, DECIMAL(10,2), VARCHAR(80), DATE */
  type: string;
  nullable: boolean;
  /** What the values look like, e.g. "whole numbers", "dates (MM/DD/YYYY)", "text" */
  kind: string;
  transform: ValueTransform;
  /** Date columns whose values fit both MM/DD and DD/MM: the user should pick */
  ambiguousDate: boolean;
  /** Suggested key: PRIMARY for an id-like unique column, INDEX for *_id columns */
  key: '' | 'PRIMARY' | 'INDEX';
  stats: ColumnStats;
}

export interface Inference {
  columns: InferredColumn[];
  rows: number;
  /** true when only the first `sampleRows` rows were read */
  sampled: boolean;
  /** Suggest adding an AUTO_INCREMENT id column (no column qualifies as the primary key) */
  addId: boolean;
}

const INT = /^-?(0|[1-9]\d*)$/;
const DEC = /^-?(0|[1-9]\d*)?\.\d+$/;
const FLOAT = /^-?(\d+\.?\d*|\.\d+)e[+-]?\d+$/i;
const BOOL_WORDS = new Set(['true', 'false', 'yes', 'no', 'y', 'n', 't', 'f', 'on', 'off']);
const TRUE_WORDS = new Set(['true', 'yes', 'y', 't', 'on', '1']);
const TIME = /^(\d{1,2}):(\d{2})(?::(\d{2})(\.\d{1,6})?)?$/;
// date, optionally followed by a time (T or space), optional Z or ±HH:MM ignored
const DATE_YMD = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(\.\d{1,6})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const DATE_XXY = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(\.\d{1,6})?)?)?$/;
const ID_LIKE = /^(id|uuid|guid|key|code|.*_id|.*_key|.*_code|.*id)$/i;
const BOOL_NAME = /^(is|has|can|should|was|allow)_|_(flag|enabled|active|deleted|visible)$|^(active|enabled|deleted|visible|flag)$/i;

/** Maximum distinct values tracked per column to decide whether it is unique (memory bound). */
const MAX_TRACKED = 1_000_000;

const validDate = (y: number, m: number, d: number) => y >= 1000 && y <= 9999 && m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
const validTime = (h: number, mi: number, s: number) => h <= 23 && mi <= 59 && s <= 59;

/** Parses a date (and optional time) in one of the supported layouts; returns the MySQL literal or null. */
export function parseDate(text: string, order: DateOrder): string | null {
  const v = text.trim();
  let y: number, m: number, d: number, rest: (string | undefined)[];
  let g = DATE_YMD.exec(v);
  if (g) {
    [y, m, d] = [Number(g[1]), Number(g[2]), Number(g[3])];
    rest = g.slice(4);
  } else {
    g = DATE_XXY.exec(v);
    if (!g || order === 'YMD') return null;
    const [a, b] = [Number(g[1]), Number(g[2])];
    [m, d] = order === 'MDY' ? [a, b] : [b, a];
    y = Number(g[3]);
    rest = g.slice(4);
  }
  if (!validDate(y, m, d)) return null;
  const date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const [hh, mm, ss, frac] = rest;
  if (hh === undefined) return date;
  const [h, mi, s] = [Number(hh), Number(mm), Number(ss ?? 0)];
  if (!validTime(h, mi, s)) return null;
  return `${date} ${String(h).padStart(2, '0')}:${mm}:${String(s).padStart(2, '0')}${frac ?? ''}`;
}

export function parseTime(text: string): string | null {
  const g = TIME.exec(text.trim());
  if (!g) return null;
  const [h, m, s] = [Number(g[1]), Number(g[2]), Number(g[3] ?? 0)];
  if (!validTime(h, m, s)) return null;
  return `${String(h).padStart(2, '0')}:${g[2]}:${String(s).padStart(2, '0')}${g[4] ?? ''}`;
}

/** Applies a transform to one CSV value (null = SQL NULL). Values that don't parse are passed through,
 * so MySQL reports them with their line number instead of the import silently changing them. */
export function applyTransform(v: string | null, t: ValueTransform): string | null {
  if (v === null || t.kind === 'none') return v;
  if (v.trim() === '') return null;
  switch (t.kind) {
    case 'emptyNull':
      return v;
    case 'bool': {
      const w = v.trim().toLowerCase();
      return TRUE_WORDS.has(w) ? '1' : BOOL_WORDS.has(w) || w === '0' ? '0' : v;
    }
    case 'date':
      return parseDate(v, t.order) ?? v;
    case 'time':
      return parseTime(v) ?? v;
  }
}

/** Turns a header into a safe column name: lower case, letters/digits/underscores, max 64 characters. */
export function columnName(header: string, index: number): string {
  let n = header
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!n) n = `column_${index + 1}`;
  if (/^\d/.test(n)) n = `c_${n}`;
  return n.slice(0, 64).replace(/_+$/, '');
}

/** Suggested table name from a file name: "Sales 2026 (final).csv" → "sales_2026_final" */
export const tableNameFromFile = (file: string) => columnName(file.replace(/(\.(csv|tsv|txt))?(\.gz)?$/i, ''), 0).replace(/^column_1$/, 'imported');

/** Collects what is needed to choose a type, one instance per CSV column. */
export class ColumnAnalyzer {
  values = 0;
  empty = 0;
  maxLength = 0;
  maxBytes = 0;
  examples: string[] = [];
  // candidate kinds (each stays true while every value fits it)
  isInt = true;
  isDec = true;
  isFloat = true;
  isBool = true;
  isTime = true;
  isJson = true;
  dateOrders = new Set<DateOrder>(['YMD', 'MDY', 'DMY']);
  hasTime = false;
  /** values that fit both MDY and DMY (day ≤ 12) don't help choose; anything else does */
  intMin: bigint | null = null;
  intMax: bigint | null = null;
  intDigits = 0;
  fracDigits = 0;
  zeroOne = true;
  leadingZero = false;
  private dateRange: Partial<Record<DateOrder, [string, string]>> = {};
  private seen: Set<string> | null = new Set();
  private unique: 'yes' | 'no' | 'unknown' = 'yes';
  private minText: string | null = null;
  private maxText: string | null = null;

  add(raw: string | null) {
    if (raw === null || raw.trim() === '') {
      this.empty++;
      return;
    }
    const v = raw.trim();
    this.values++;
    if (raw.length > this.maxLength) this.maxLength = raw.length;
    const bytes = typeof Buffer !== 'undefined' ? Buffer.byteLength(raw) : raw.length * 4;
    if (bytes > this.maxBytes) this.maxBytes = bytes;
    if (this.examples.length < 5 && !this.examples.includes(raw)) this.examples.push(raw.length > 60 ? raw.slice(0, 57) + '…' : raw);
    if (this.seen) {
      if (this.seen.has(v)) {
        this.seen = null;
        this.unique = 'no';
      } else if (this.seen.size >= MAX_TRACKED) {
        this.seen = null;
        this.unique = 'unknown';
      } else this.seen.add(v);
    }

    const isInt = INT.test(v);
    if (isInt && v.length > 1 && v.startsWith('0')) this.leadingZero = true;
    if (/^-?0\d/.test(v)) this.leadingZero = true; // "007": an identifier, not a number
    if (this.isInt && !isInt) this.isInt = false;
    if (this.isInt) {
      const n = BigInt(v);
      if (this.intMin === null || n < this.intMin) {
        this.intMin = n;
        this.minText = v;
      }
      if (this.intMax === null || n > this.intMax) {
        this.intMax = n;
        this.maxText = v;
      }
      if (v !== '0' && v !== '1') this.zeroOne = false;
    }
    if (this.isDec) {
      if (isInt || DEC.test(v)) {
        const [ip, fp = ''] = v.replace('-', '').split('.');
        this.intDigits = Math.max(this.intDigits, ip.replace(/^0+(?=\d)/, '').length || 1);
        this.fracDigits = Math.max(this.fracDigits, fp.length);
        if (!this.isInt) this.trackMinMaxNumber(v);
      } else this.isDec = false;
    }
    if (this.isFloat && !(isInt || DEC.test(v) || FLOAT.test(v))) this.isFloat = false;
    if (this.isBool && !BOOL_WORDS.has(v.toLowerCase())) this.isBool = false;
    if (this.isTime && !TIME.test(v)) this.isTime = false;
    if (this.dateOrders.size) {
      for (const o of [...this.dateOrders]) {
        const iso = parseDate(v, o);
        if (!iso) {
          this.dateOrders.delete(o);
          continue;
        }
        // keep the range per reading of the dates, compared as YYYY-MM-DD
        const r = this.dateRange[o];
        if (!r) this.dateRange[o] = [iso, iso];
        else {
          if (iso < r[0]) r[0] = iso;
          if (iso > r[1]) r[1] = iso;
        }
      }
      if (this.dateOrders.size && /\d[T ]\d/.test(v)) this.hasTime = true;
    }
    if (this.isJson) {
      if (!/^[[{]/.test(v)) this.isJson = false;
      else {
        try {
          JSON.parse(v);
        } catch {
          this.isJson = false;
        }
      }
    }
  }

  private trackMinMaxNumber(v: string) {
    const n = Number(v);
    if (this.minText === null || n < Number(this.minText)) this.minText = v;
    if (this.maxText === null || n > Number(this.maxText)) this.maxText = v;
  }
  stats(order?: DateOrder): ColumnStats {
    const numericOrDate = (this.isDec || this.dateOrders.size > 0) && this.values > 0;
    const range = this.dateOrders.size && !this.isDec ? this.dateRange[order ?? [...this.dateOrders][0]] : undefined;
    if (range) return { ...this.statsBase(), min: range[0], max: range[1] };
    return {
      values: this.values,
      empty: this.empty,
      maxLength: this.maxLength,
      examples: this.examples,
      min: numericOrDate ? this.minText : null,
      max: numericOrDate ? this.maxText : null,
      unique: this.values === 0 || this.unique === 'unknown' ? null : this.unique === 'yes',
    };
  }

  private statsBase() {
    return {
      values: this.values,
      empty: this.empty,
      maxLength: this.maxLength,
      examples: this.examples,
      unique: this.values === 0 || this.unique === 'unknown' ? null : this.unique === 'yes',
    };
  }
}

const INT_TYPES: [string, bigint, bigint, bigint][] = [
  // name, signed min, signed max, unsigned max
  ['TINYINT', BigInt('-128'), BigInt('127'), BigInt('255')],
  ['SMALLINT', BigInt('-32768'), BigInt('32767'), BigInt('65535')],
  ['MEDIUMINT', BigInt('-8388608'), BigInt('8388607'), BigInt('16777215')],
  ['INT', BigInt('-2147483648'), BigInt('2147483647'), BigInt('4294967295')],
  ['BIGINT', BigInt('-9223372036854775808'), BigInt('9223372036854775807'), BigInt('18446744073709551615')],
];

function intType(min: bigint, max: bigint, roomy: boolean): string | null {
  // Ids and counters grow: don't pick a type that is already nearly full
  const headroom = (x: bigint) => (roomy ? x * BigInt(2) : x);
  const unsigned = min >= BigInt('0');
  for (const [name, smin, smax, umax] of INT_TYPES) {
    if (name !== 'INT' && name !== 'BIGINT') continue; // INT at least: tables grow beyond the sample
    if (unsigned ? headroom(max) <= umax : min >= smin && headroom(max) <= smax) return unsigned ? `${name} UNSIGNED` : name;
  }
  return unsigned && max <= BigInt('18446744073709551615') ? 'BIGINT UNSIGNED' : null;
}

function textType(maxLength: number, maxBytes: number): string {
  if (maxLength <= 255) {
    // round up with some headroom: 1-16 → 32, then the next multiple of 50
    const n = Math.min(255, Math.max(32, Math.ceil((maxLength * 1.25) / 50) * 50));
    return `VARCHAR(${n})`;
  }
  if (maxLength <= 1000) return `VARCHAR(${Math.min(1000, Math.ceil((maxLength * 1.2) / 100) * 100)})`;
  // TEXT holds 65,535 bytes; utf8mb4 needs up to 4 per character
  if (maxBytes <= 60_000) return 'TEXT';
  if (maxBytes <= 16_000_000) return 'MEDIUMTEXT';
  return 'LONGTEXT';
}

export function inferColumn(header: string, name: string, a: ColumnAnalyzer): Omit<InferredColumn, 'key'> {
  const stats = a.stats();
  const nullable = a.empty > 0;
  const base = { header, name, nullable, ambiguousDate: false, stats };
  if (a.values === 0) return { ...base, nullable: true, type: 'VARCHAR(255)', kind: 'empty', transform: { kind: 'emptyNull' } };

  if (a.isBool) return { ...base, type: 'TINYINT(1)', kind: 'yes/no', transform: { kind: 'bool' } };
  if (a.isInt && !a.leadingZero && a.intMin !== null && a.intMax !== null) {
    if (a.zeroOne && BOOL_NAME.test(name)) return { ...base, type: 'TINYINT(1)', kind: 'yes/no (0/1)', transform: { kind: 'emptyNull' } };
    const t = intType(a.intMin, a.intMax, ID_LIKE.test(name));
    if (t) return { ...base, type: t, kind: 'whole numbers', transform: { kind: 'emptyNull' } };
  }
  if (a.isDec && !a.leadingZero) {
    const scale = Math.min(a.fracDigits, 30);
    const precision = a.intDigits + scale;
    if (precision <= 65) {
      // a little room for larger values: +2 integer digits, at most 65
      const p = Math.min(65, precision + 2);
      return { ...base, type: `DECIMAL(${p},${scale})`, kind: 'decimal numbers', transform: { kind: 'emptyNull' } };
    }
  }
  if (a.isFloat && !a.leadingZero) return { ...base, type: 'DOUBLE', kind: 'numbers', transform: { kind: 'emptyNull' } };
  if (a.dateOrders.size) {
    // Prefer an unambiguous order; with only day ≤ 12 values both MDY and DMY fit
    const orders = [...a.dateOrders];
    const order: DateOrder = orders.includes('YMD') ? 'YMD' : orders.includes('MDY') ? 'MDY' : 'DMY';
    const ambiguous = !orders.includes('YMD') && orders.includes('MDY') && orders.includes('DMY');
    const layout = order === 'YMD' ? 'YYYY-MM-DD' : order === 'MDY' ? 'MM/DD/YYYY' : 'DD/MM/YYYY';
    return {
      ...base,
      stats: a.stats(order),
      type: a.hasTime ? 'DATETIME' : 'DATE',
      kind: `${a.hasTime ? 'dates and times' : 'dates'} (${layout})`,
      transform: { kind: 'date', order },
      ambiguousDate: ambiguous,
    };
  }
  if (a.isTime) return { ...base, type: 'TIME', kind: 'times', transform: { kind: 'time' } };
  if (a.isJson) return { ...base, type: 'JSON', kind: 'JSON', transform: { kind: 'emptyNull' } };
  return { ...base, type: textType(a.maxLength, a.maxBytes), kind: a.leadingZero && /^\d+$/.test(a.examples[0] ?? '') ? 'codes with leading zeros' : 'text', transform: { kind: 'none' } };
}

/** Builds the suggestions once every row has been seen. */
export function finishInference(headers: string[], analyzers: ColumnAnalyzer[], rows: number, sampled: boolean): Inference {
  const used = new Set<string>();
  const columns: InferredColumn[] = analyzers.map((a, i) => {
    let name = columnName(headers[i] ?? '', i);
    for (let k = 2; used.has(name); k++) name = `${name.slice(0, 60)}_${k}`;
    used.add(name);
    return { ...inferColumn(headers[i] || `Column ${i + 1}`, name, a), key: '' };
  });

  // Primary key: an id-like column with a value in every row and no repeats (whole numbers or short codes)
  const pk = columns.find(
    (c) =>
      ID_LIKE.test(c.name) &&
      !c.nullable &&
      c.stats.unique === true &&
      (/INT/.test(c.type) || (/^VARCHAR\((\d+)\)$/.test(c.type) && c.stats.maxLength <= 64)) &&
      !/^TINYINT\(1\)$/.test(c.type),
  );
  if (pk) pk.key = 'PRIMARY';
  // Index columns that look like references to other tables
  for (const c of columns) if (c !== pk && /_id$/i.test(c.name) && /INT|VARCHAR/.test(c.type)) c.key = 'INDEX';
  return { columns, rows, sampled, addId: !pk };
}
