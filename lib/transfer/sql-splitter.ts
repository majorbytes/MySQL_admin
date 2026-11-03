// Streaming SQL statement splitter for imports. Handles quotes, comments, MySQL
// executable comments (/*!40101 ... */) and the mysql client's DELIMITER command
// (used by mysqldump for triggers/procedures). Text arrives in arbitrary chunks;
// a few characters are held back at chunk ends so tokens split across chunks
// (`--`, `/*`, `*/`, `\'`, multi-char delimiters) are still recognized.

export interface SplitStatement {
  sql: string;
  line: number; // 1-based line where the statement starts
}

type State = 'normal' | 'squote' | 'dquote' | 'backtick' | 'line' | 'block' | 'exec';
const MAX_STATEMENT_CHARS = 256 * 1024 * 1024;

export class StatementSplitter {
  private buf = '';
  private stmt = '';
  private state: State = 'normal';
  private delimiter = ';';
  private atLineStart = true;
  private line = 1;
  private stmtLine = 1;

  push(text: string): SplitStatement[] {
    this.buf += text;
    return this.process(false);
  }

  end(): SplitStatement[] {
    const out = this.process(true);
    if (this.state === 'squote' || this.state === 'dquote' || this.state === 'backtick') {
      throw new Error(`Unterminated string or identifier starting near line ${this.stmtLine}`);
    }
    this.emit(out);
    return out;
  }

  private emit(out: SplitStatement[]) {
    const sql = this.stmt.trim();
    if (sql) out.push({ sql, line: this.stmtLine });
    this.stmt = '';
  }

  private append(ch: string) {
    if (this.stmt.trim() === '' && !/\s/.test(ch)) this.stmtLine = this.line;
    this.stmt += ch;
    if (this.stmt.length > MAX_STATEMENT_CHARS) throw new Error(`Statement near line ${this.stmtLine} is larger than 256 MB`);
  }

  private process(final: boolean): SplitStatement[] {
    const out: SplitStatement[] = [];
    const s = this.buf;
    const n = s.length;
    const lookahead = Math.max(3, this.delimiter.length);
    let i = 0;

    while (i < n) {
      if (!final && n - i < lookahead) break; // wait for more text
      const ch = s[i];

      switch (this.state) {
        case 'squote':
        case 'dquote':
        case 'backtick': {
          const q = this.state === 'squote' ? "'" : this.state === 'dquote' ? '"' : '`';
          this.append(ch);
          i++;
          if (ch === '\n') this.line++;
          if (ch === '\\' && q !== '`' && i < n) {
            if (s[i] === '\n') this.line++;
            this.append(s[i++]);
          } else if (ch === q) {
            if (s[i] === q) this.append(s[i++]);
            else this.state = 'normal';
          }
          continue;
        }
        case 'line':
          if (ch === '\n') {
            this.state = 'normal';
            this.line++;
            this.atLineStart = true;
            this.append('\n');
          }
          i++;
          continue;
        case 'block':
          if (ch === '\n') this.line++;
          if (ch === '*' && s[i + 1] === '/') {
            this.state = 'normal';
            this.append(' ');
            i += 2;
          } else i++;
          continue;
        case 'exec':
          if (ch === '\n') this.line++;
          if (ch === '*' && s[i + 1] === '/') {
            this.append('*/');
            this.state = 'normal';
            i += 2;
          } else {
            this.append(ch);
            i++;
          }
          continue;
      }

      // normal state
      if (this.atLineStart && this.stmt.trim() === '') {
        const nl = s.indexOf('\n', i);
        const head = s.slice(i, nl === -1 ? n : nl);
        const lead = head.trimStart();
        const maybeDelimiter =
          /^DELIMITER\s/i.test(lead) || (lead.length < 10 && 'DELIMITER'.startsWith(lead.toUpperCase()));
        if (maybeDelimiter && nl === -1 && !final) break; // need the whole line to decide
        if (/^\s*DELIMITER\s+\S+/i.test(head)) {
          const m = /^\s*DELIMITER\s+(\S+)/i.exec(head);
          if (m) {
            this.delimiter = m[1];
            i = nl === -1 ? n : nl + 1;
            this.line++;
            this.stmt = '';
            continue;
          }
        }
      }

      if (s.startsWith(this.delimiter, i)) {
        this.emit(out);
        i += this.delimiter.length;
        this.atLineStart = false;
        continue;
      }

      if (ch === "'" || ch === '"' || ch === '`') {
        this.state = ch === "'" ? 'squote' : ch === '"' ? 'dquote' : 'backtick';
        this.append(ch);
        this.atLineStart = false;
        i++;
        continue;
      }
      if (ch === '#' || (ch === '-' && s[i + 1] === '-' && (i + 2 >= n || /\s/.test(s[i + 2])))) {
        this.state = 'line';
        i++;
        continue;
      }
      if (ch === '/' && s[i + 1] === '*') {
        if (s[i + 2] === '!') {
          this.state = 'exec';
          this.append('/*!');
          i += 3;
        } else {
          this.state = 'block';
          i += 2;
        }
        continue;
      }

      this.append(ch);
      if (ch === '\n') {
        this.line++;
        this.atLineStart = true;
      } else if (!/\s/.test(ch)) this.atLineStart = false;
      i++;
    }

    this.buf = s.slice(i);
    return out;
  }
}
