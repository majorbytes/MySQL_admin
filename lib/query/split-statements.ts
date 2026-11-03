export class SplitError extends Error {}

/** Splits on `;` outside quotes/identifiers/comments. Keeps MySQL executable comments (/*! ... *\/). */
export function splitStatements(input: string): string[] {
  if (/^\s*DELIMITER\s+/im.test(input)) {
    throw new SplitError(
      'DELIMITER is not supported; run CREATE PROCEDURE/TRIGGER bodies as a single statement.',
    );
  }
  const out: string[] = [];
  let buf = '';
  const push = () => {
    const s = buf.trim();
    if (s) out.push(s);
    buf = '';
  };

  for (let i = 0, n = input.length; i < n; ) {
    const ch = input[i];
    const next = input[i + 1];

    if (ch === "'" || ch === '"' || ch === '`') {
      const q = ch;
      buf += input[i++];
      let closed = false;
      while (i < n) {
        const c = input[i++];
        buf += c;
        if (c === '\\' && q !== '`' && i < n) {
          buf += input[i++];
          continue;
        }
        if (c === q) {
          if (input[i] === q) {
            buf += input[i++]; // doubled quote escape
            continue;
          }
          closed = true;
          break;
        }
      }
      if (!closed) throw new SplitError(`Unterminated ${q} literal`);
      continue;
    }
    if (ch === '#' || (ch === '-' && next === '-' && /\s/.test(input[i + 2] ?? ' '))) {
      while (i < n && input[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = input.indexOf('*/', i + 2);
      const stop = end === -1 ? n : end + 2;
      buf += input[i + 2] === '!' ? input.slice(i, stop) : ' ';
      i = stop;
      continue;
    }
    if (ch === ';') {
      push();
      i++;
      continue;
    }
    buf += input[i++];
  }
  push();
  return out;
}
