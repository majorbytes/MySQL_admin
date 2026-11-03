// RFC 4180 CSV, shared by the server (import/export) and the browser (import preview).

export const NULL_MARKERS = ['\\N', 'empty', 'NULL', 'none'] as const;
export type NullMarker = (typeof NULL_MARKERS)[number];
export const DELIMITERS = [',', ';', '\t', '|'] as const;
export type Delimiter = (typeof DELIMITERS)[number];

export type CsvValue = string | number | null | Uint8Array;

/** Text written for SQL NULL. Quoted strings are never treated as NULL on import. */
const nullText = (m: NullMarker) => (m === 'empty' ? '' : m === 'none' ? '' : m);

export function csvField(v: CsvValue, delimiter: Delimiter, nullMarker: NullMarker): string {
  if (v === null) return nullText(nullMarker);
  let s: string;
  if (typeof v === 'number') return String(v);
  if (v instanceof Uint8Array) s = '0x' + Array.from(v, (b) => b.toString(16).padStart(2, '0')).join('');
  else s = v;
  const mustQuote =
    s === '' || s.includes(delimiter) || /["\r\n]/.test(s) || s !== s.trim() || s === nullText(nullMarker) || s === '\\N' || s === 'NULL';
  return mustQuote ? `"${s.replace(/"/g, '""')}"` : s;
}

export const csvRow = (values: CsvValue[], delimiter: Delimiter, nullMarker: NullMarker) =>
  values.map((v) => csvField(v, delimiter, nullMarker)).join(delimiter) + '\r\n';

/** Streaming parser: push() text chunks, get complete rows back. Unquoted NULL markers become null. */
export class CsvParser {
  private field = '';
  private quoted = false; // current field was quoted
  private inQuotes = false;
  private pendingQuote = false; // saw a quote inside a quoted field; next char decides
  private lastWasCR = false;
  private row: (string | null)[] = [];
  private started = false;
  /** 1-based current line number */
  line = 1;
  private rowStart = 1;
  /** Start line of each row returned by the last push()/end() call (parallel array) */
  lastLines: number[] = [];

  constructor(
    private readonly delimiter: Delimiter = ',',
    private readonly nullMarker: NullMarker = '\\N',
  ) {}

  private endField() {
    let v: string | null = this.field;
    if (!this.quoted) {
      if (this.nullMarker === '\\N' && v === '\\N') v = null;
      else if (this.nullMarker === 'NULL' && v === 'NULL') v = null;
      else if (this.nullMarker === 'empty' && v === '') v = null;
    }
    this.row.push(v);
    this.field = '';
    this.quoted = false;
  }

  private endRow(out: (string | null)[][]) {
    const wasQuoted = this.quoted;
    this.endField();
    // skip blank lines (but keep a line holding a single quoted empty string)
    if (!(this.row.length === 1 && (this.row[0] === '' || this.row[0] === null) && !wasQuoted)) {
      out.push(this.row);
      this.lastLines.push(this.rowStart);
    }
    this.row = [];
  }

  push(text: string): (string | null)[][] {
    const out: (string | null)[][] = [];
    this.lastLines = [];
    let i = 0;
    if (!this.started) {
      this.started = true;
      if (text.charCodeAt(0) === 0xfeff) i = 1; // UTF-8 BOM
    }
    for (; i < text.length; i++) {
      const ch = text[i];
      if (this.inQuotes) {
        if (this.pendingQuote) {
          this.pendingQuote = false;
          if (ch === '"') {
            this.field += '"';
            continue;
          }
          this.inQuotes = false; // closing quote; fall through to handle ch normally
        } else if (ch === '"') {
          this.pendingQuote = true;
          continue;
        } else {
          if (ch === '\n') this.line++;
          this.field += ch;
          continue;
        }
      }
      if (ch === '\n' && this.lastWasCR) {
        this.lastWasCR = false;
        continue;
      }
      this.lastWasCR = false;
      if (ch === '"' && this.field === '' && !this.quoted) {
        this.inQuotes = true;
        this.quoted = true;
      } else if (ch === this.delimiter) {
        this.endField();
      } else if (ch === '\r' || ch === '\n') {
        this.lastWasCR = ch === '\r';
        this.line++;
        this.endRow(out);
        this.rowStart = this.line;
      } else {
        this.field += ch;
      }
    }
    return out;
  }

  end(): (string | null)[][] {
    const out: (string | null)[][] = [];
    this.lastLines = [];
    if (this.inQuotes && !this.pendingQuote) throw new Error(`Unterminated quoted field starting before line ${this.line}`);
    this.inQuotes = false;
    this.pendingQuote = false;
    if (this.field !== '' || this.quoted || this.row.length) this.endRow(out);
    return out;
  }
}

/** Guess the delimiter from the first line of a sample. */
export function detectDelimiter(sample: string): Delimiter {
  const firstLine = sample.split(/\r?\n/, 1)[0] ?? '';
  let best: Delimiter = ',';
  let bestCount = 0;
  for (const d of DELIMITERS) {
    const n = firstLine.split(d).length - 1;
    if (n > bestCount) {
      best = d;
      bestCount = n;
    }
  }
  return best;
}
