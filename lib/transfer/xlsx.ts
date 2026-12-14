import 'server-only';
import { Zip, ZipDeflate } from 'fflate';

/**
 * Minimal streaming .xlsx (Office Open XML) writer: one worksheet per table, rows written as they
 * arrive, zipped on the fly with fflate. Inline strings (no shared-string table) keep memory flat.
 * Excel limits: 1,048,576 rows per sheet (extra rows continue on "name (2)"), 32,767 characters per cell.
 */

export const MAX_ROWS = 1_048_576;
const MAX_CELL = 32_767;
const enc = new TextEncoder();

// Styles: 0 default, 1 bold header, 2 date, 3 date-time
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="165" formatCode="yyyy\\-mm\\-dd hh:mm:ss"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="4">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

// XML 1.0 can't carry most control characters at all
const BAD = /[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g;
const esc = (s: string) => s.replace(BAD, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const col = (i: number) => {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

const DAY_MS = 86_400_000;
const EPOCH = Date.UTC(1899, 11, 30);
/** 'YYYY-MM-DD[ HH:MM:SS[.ffffff]]' → Excel serial number, or null (zero dates, out of range). */
function excelDate(s: string): { serial: number; time: boolean } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}):(\d{2})(\.\d+)?)?$/.exec(s);
  if (!m || m[1] === '0000' || m[2] === '00' || m[3] === '00') return null;
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0), m[7] ? Math.round(+m[7] * 1000) : 0);
  if (Number.isNaN(ms) || +m[1] < 1900) return null;
  return { serial: (ms - EPOCH) / DAY_MS, time: m[4] !== undefined };
}

export type XlsxKind = 'number' | 'date' | 'text';

/** How a column's values should be written, from its MySQL data type. */
export function xlsxKind(dataType: string): XlsxKind {
  const t = dataType.toLowerCase();
  if (/^(tinyint|smallint|mediumint|int|integer|bigint|decimal|numeric|float|double|real|year)$/.test(t)) return 'number';
  if (/^(date|datetime|timestamp)$/.test(t)) return 'date';
  return 'text';
}

function cell(ref: string, v: unknown, kind: XlsxKind, truncated: { n: number }): string {
  if (v === null || v === undefined) return '';
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) {
    const hex = `0x${Buffer.from(v).toString('hex')}`;
    if (hex.length > MAX_CELL) truncated.n++;
    return `<c r="${ref}" t="inlineStr"><is><t>${hex.slice(0, MAX_CELL)}</t></is></c>`;
  }
  if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"><v>${v}</v></c>`;
  const s = String(v);
  if (kind === 'number' && /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(s)) {
    // Excel keeps 15 significant digits: longer values stay text so nothing is silently rounded
    const digits = s.replace(/^-/, '').replace(/e.*$/i, '').replace('.', '').replace(/^0+/, '').length;
    if (digits <= 15) return `<c r="${ref}"><v>${Number(s)}</v></c>`;
  }
  if (kind === 'date') {
    const d = excelDate(s);
    if (d) return `<c r="${ref}" s="${d.time ? 3 : 2}"><v>${d.serial}</v></c>`;
  }
  if (s.length > MAX_CELL) truncated.n++;
  const text = esc(s.slice(0, MAX_CELL));
  return `<c r="${ref}" t="inlineStr"><is><t${/^\s|\s$/.test(text) ? ' xml:space="preserve"' : ''}>${text}</t></is></c>`;
}

/** Sheet names: 31 characters, none of []:*?/\, unique (case-insensitive). */
function sheetName(want: string, used: Set<string>): string {
  const base = want.replace(/[[\]:*?/\\]/g, '_').slice(0, 31) || 'Sheet';
  let name = base;
  for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base.slice(0, 31 - String(i).length - 3)} (${i})`;
  used.add(name.toLowerCase());
  return name;
}

export class XlsxWriter {
  private out: Uint8Array[] = [];
  private zip: Zip;
  private sheets: string[] = [];
  private used = new Set<string>();
  private file: ZipDeflate | null = null;
  private row = 0;
  private columns: { name: string; kind: XlsxKind }[] = [];
  private title = '';
  private part = 1;
  readonly truncated = { n: 0 };
  private failed: Error | null = null;

  constructor() {
    this.zip = new Zip((err, chunk) => {
      if (err) this.failed = err;
      else this.out.push(chunk);
    });
  }

  /** Compressed bytes produced so far (call after each write to stream them out). */
  drain(): Uint8Array[] {
    if (this.failed) throw this.failed;
    const o = this.out;
    this.out = [];
    return o;
  }

  private add(name: string, text: string) {
    const f = new ZipDeflate(name, { level: 6 });
    this.zip.add(f);
    f.push(enc.encode(text), true);
  }

  /** Starts a worksheet with a bold, frozen header row. */
  startSheet(title: string, columns: { name: string; kind: XlsxKind }[]) {
    this.endSheet();
    this.title = title;
    this.columns = columns;
    const name = sheetName(this.part > 1 ? `${title} (${this.part})` : title, this.used);
    this.sheets.push(name);
    this.file = new ZipDeflate(`xl/worksheets/sheet${this.sheets.length}.xml`, { level: 6 });
    this.zip.add(this.file);
    const widths = columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.min(60, Math.max(10, c.name.length + 4))}" customWidth="1"/>`).join('');
    this.file.push(
      enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
          `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
          (columns.length ? `<cols>${widths}</cols>` : '') +
          `<sheetData><row r="1">${columns.map((c, i) => `<c r="${col(i)}1" t="inlineStr" s="1"><is><t>${esc(c.name)}</t></is></c>`).join('')}</row>`,
      ),
    );
    this.row = 1;
  }

  writeRow(values: unknown[]) {
    if (!this.file) throw new Error('No sheet started');
    if (this.row >= MAX_ROWS) {
      // Excel's row limit: continue on the next sheet
      this.part++;
      this.startSheet(this.title, this.columns);
    }
    this.row++;
    const r = this.row;
    this.file!.push(enc.encode(`<row r="${r}">${values.map((v, i) => cell(`${col(i)}${r}`, v, this.columns[i]?.kind ?? 'text', this.truncated)).join('')}</row>`));
  }

  private endSheet() {
    if (!this.file) return;
    this.file.push(enc.encode('</sheetData></worksheet>'), true);
    this.file = null;
  }

  /** Next table: resets the overflow counter. */
  nextTable() {
    this.endSheet();
    this.part = 1;
  }

  /** Writes the workbook parts that list the sheets, and closes the zip. */
  finish() {
    this.endSheet();
    if (!this.sheets.length) {
      this.startSheet('Sheet1', []);
      this.endSheet();
    }
    const n = this.sheets.length;
    this.add(
      '[Content_Types].xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
        Array.from({ length: n }, (_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
        `</Types>`,
    );
    this.add(
      '_rels/.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    );
    this.add(
      'xl/workbook.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>` +
        this.sheets.map((s, i) => `<sheet name="${esc(s)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
        `</sheets></workbook>`,
    );
    this.add(
      'xl/_rels/workbook.xml.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        this.sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
        `<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    );
    this.add('xl/styles.xml', STYLES);
    this.zip.end();
    this.out = [fixCentralDirectory(Buffer.concat(this.out))];
  }
}

/**
 * fflate streams every entry with a data descriptor (local header flag bit 3) but leaves that bit
 * clear in the central directory. Excel copes; LibreOffice rejects the mismatch. The central
 * directory is the last thing written, so set the bit there (the tail always holds all of it).
 */
function fixCentralDirectory(tail: Buffer): Buffer {
  const eocd = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) return tail;
  const size = tail.readUInt32LE(eocd + 12);
  let p = eocd - size;
  if (p < 0) return tail;
  while (p < eocd && tail.readUInt32LE(p) === 0x02014b50) {
    tail.writeUInt16LE(tail.readUInt16LE(p + 8) | 0x0008, p + 8);
    p += 46 + tail.readUInt16LE(p + 28) + tail.readUInt16LE(p + 30) + tail.readUInt16LE(p + 32);
  }
  return tail;
}
