import type { CellValue, ColumnMeta } from './types';

/** crypto.randomUUID only exists in secure contexts (https/localhost); fall back for http://server:port. */
export function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Statements that deserve a confirmation prompt. This is a UX guard against typos,
 * not a security control (MySQL grants are the security boundary).
 */
export function findDangerous(statements: string[]): string[] {
  return statements.filter((s) => {
    const t = s.trim().toUpperCase();
    if (/^(DROP|TRUNCATE)\b/.test(t)) return true;
    if (/^ALTER\s+TABLE\b[\s\S]*\bDROP\b/.test(t)) return true;
    if (/^(DELETE|UPDATE)\b/.test(t) && !/\bWHERE\b/.test(t)) return true;
    return false;
  });
}

const NUMERIC_TYPES = new Set([
  'TINY', 'SHORT', 'LONG', 'INT24', 'LONGLONG', 'FLOAT', 'DOUBLE', 'DECIMAL', 'NEWDECIMAL', 'YEAR',
]);
export const isNumericColumn = (c: ColumnMeta) => NUMERIC_TYPES.has(c.type);

export function cellToText(v: CellValue): string {
  if (v === null) return 'NULL';
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  if ('$binary' in v) return `0x${v.hex}${v.length > 64 ? '…' : ''}`;
  return v.preview;
}

export function toTsv(columns: ColumnMeta[], rows: CellValue[][]): string {
  const clean = (s: string) => s.replace(/[\t\r\n]+/g, ' ');
  return [columns.map((c) => clean(c.name)).join('\t'), ...rows.map((r) => r.map((v) => clean(cellToText(v))).join('\t'))].join('\n');
}

/** navigator.clipboard is also secure-context only; fall back to execCommand over plain http. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  return ok;
}
