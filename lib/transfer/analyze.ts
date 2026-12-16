import 'server-only';
import { CsvParser, type Delimiter, type NullMarker } from './csv';
import { readText } from './import';
import { ColumnAnalyzer, finishInference, type Inference } from './infer';

export type AnalyzeEvent =
  | { type: 'progress'; bytesRead: number; totalBytes: number; rows: number }
  | { type: 'result'; inference: Inference }
  | { type: 'error'; message: string; line?: number }
  | { type: 'heartbeat' };

const PROGRESS_EVERY_MS = 250;
const MAX_COLUMNS = 1000;

/** Reads the uploaded CSV (all of it, or the first `sampleRows` data rows) and suggests a column for each field. */
export async function* analyzeCsv(o: {
  path: string;
  size: number;
  delimiter: Delimiter;
  hasHeader: boolean;
  nullMarker: NullMarker;
  sampleRows: number | null;
  signal: AbortSignal;
}): AsyncGenerator<AnalyzeEvent> {
  const parser = new CsvParser(o.delimiter, o.nullMarker);
  let headers: string[] | null = o.hasHeader ? null : [];
  let analyzers: ColumnAnalyzer[] = [];
  let rows = 0;
  let bytesRead = 0;
  let last = 0;
  let sampled = false;
  let error: AnalyzeEvent | null = null;

  const take = (parsed: (string | null)[][], lines: number[]) => {
    for (const [k, row] of parsed.entries()) {
      if (headers === null) {
        headers = row.map((h) => (h ?? '').trim());
        if (headers.length > MAX_COLUMNS) {
          error = { type: 'error', message: `The file has ${headers.length} columns; at most ${MAX_COLUMNS} are supported.` };
          return;
        }
        analyzers = headers.map(() => new ColumnAnalyzer());
        continue;
      }
      if (!analyzers.length) {
        if (row.length > MAX_COLUMNS) {
          error = { type: 'error', message: `The file has ${row.length} columns; at most ${MAX_COLUMNS} are supported.` };
          return;
        }
        analyzers = row.map(() => new ColumnAnalyzer());
      }
      if (row.length !== analyzers.length) {
        error = {
          type: 'error',
          message: `This row has ${row.length} fields; the ${o.hasHeader ? 'header has' : 'first row has'} ${analyzers.length}. Check the delimiter and quoting.`,
          line: lines[k],
        };
        return;
      }
      for (let i = 0; i < row.length; i++) analyzers[i].add(row[i]);
      rows++;
      if (o.sampleRows !== null && rows >= o.sampleRows) {
        sampled = true;
        return;
      }
    }
  };

  try {
    for await (const chunk of readText(o.path)) {
      if (o.signal.aborted) return;
      bytesRead = chunk.end;
      take(parser.push(chunk.text), parser.lastLines);
      if (error) {
        yield error;
        return;
      }
      if (sampled) break;
      if (Date.now() - last > PROGRESS_EVERY_MS) {
        last = Date.now();
        yield { type: 'progress', bytesRead, totalBytes: o.size, rows };
      }
    }
    if (!sampled) {
      take(parser.end(), parser.lastLines);
      if (error) {
        yield error;
        return;
      }
    }
  } catch (err) {
    yield { type: 'error', message: (err as Error).message };
    return;
  }
  if (!analyzers.length) {
    yield { type: 'error', message: o.hasHeader ? 'The file has a header but no data rows.' : 'The file is empty.' };
    return;
  }
  yield { type: 'progress', bytesRead: sampled ? bytesRead : o.size, totalBytes: o.size, rows };
  const hdrs: string[] = headers ?? [];
  yield { type: 'result', inference: finishInference(hdrs.length ? hdrs : analyzers.map((_, i) => `Column ${i + 1}`), analyzers, rows, sampled) };
}
