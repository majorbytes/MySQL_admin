'use client';
import { useState } from 'react';
import { Check, CheckCircle2, ClipboardCopy, Loader2, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CellView } from '@/components/explorer/cell-view';
import { cn } from '@/lib/utils';
import { formatInt } from '@/lib/explorer/format';
import { copyText, isNumericColumn, toTsv } from '@/lib/query/client-utils';
import type { StatementResult as Result } from '@/hooks/use-query-runner';

export function StatementResult({ result, showSql }: { result: Result; showSql: boolean }) {
  const [copied, setCopied] = useState(false);
  const { status, columns, rows } = result;

  const copy = async () => {
    if (!columns) return;
    if (await copyText(toTsv(columns, rows))) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <section className="overflow-hidden rounded-md border" aria-label={`Statement ${result.index + 1} result`}>
      <header className="flex flex-wrap items-center gap-2 border-b bg-muted/40 px-3 py-2 text-sm">
        {status === 'running' && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Running" />}
        {(status === 'resultset' || status === 'ok') && <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-label="Succeeded" />}
        {status === 'error' && <XCircle className="h-4 w-4 text-destructive" aria-label="Failed" />}
        {showSql && <span className="text-xs text-muted-foreground">#{result.index + 1}</span>}
        {showSql && (
          <code className="min-w-0 flex-1 truncate font-mono text-xs" title={result.sql}>
            {result.sql}
          </code>
        )}
        <span className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
          {status === 'running' && result.columns && <span className="tabular-nums">{formatInt(rows.length)} rows…</span>}
          {status === 'resultset' && (
            <Badge variant="secondary" className="tabular-nums">
              {result.truncated
                ? `${formatInt(rows.length)} of ${formatInt(result.rowCount ?? 0)} rows`
                : `${formatInt(result.rowCount ?? rows.length)} ${result.rowCount === 1 ? 'row' : 'rows'}`}
            </Badge>
          )}
          {status === 'ok' && result.ok && (
            <Badge variant="secondary" className="tabular-nums">
              {formatInt(result.ok.affectedRows)} affected
            </Badge>
          )}
          {result.elapsedMs != null && <span className="tabular-nums">{result.elapsedMs} ms</span>}
          {status === 'resultset' && columns && rows.length > 0 && (
            <Button variant="ghost" size="sm" className="h-7 px-2" onClick={copy} aria-label="Copy results as TSV">
              {copied ? <Check className="h-3.5 w-3.5" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
              <span className="ml-1">{copied ? 'Copied' : 'Copy'}</span>
            </Button>
          )}
        </span>
      </header>

      {status === 'error' && result.error && (
        <p role="alert" className="whitespace-pre-wrap px-3 py-3 font-mono text-sm text-destructive">
          {result.error.errno && result.error.code !== 'TIMEOUT' && result.error.code !== 'CANCELLED'
            ? `ERROR ${result.error.errno}${result.error.sqlState ? ` (${result.error.sqlState})` : ''}: `
            : ''}
          {result.error.message}
        </p>
      )}

      {status === 'ok' && result.ok && (
        <p className="px-3 py-3 text-sm text-muted-foreground">
          Query OK, {formatInt(result.ok.affectedRows)} {result.ok.affectedRows === 1 ? 'row' : 'rows'} affected
          {result.ok.insertId !== '0' && <> · insert id {result.ok.insertId}</>}
          {result.ok.warningCount > 0 && <> · {result.ok.warningCount} warning(s)</>}
          {result.ok.info && <span className="block text-xs">{result.ok.info}</span>}
        </p>
      )}

      {columns && (
        <div className="max-h-[55vh] overflow-auto">
          <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                {columns.map((c, i) => (
                  <th
                    key={i}
                    scope="col"
                    className={cn(
                      'sticky top-0 z-10 border-b bg-muted px-3 py-1.5 text-left font-medium',
                      isNumericColumn(c) && 'text-right',
                    )}
                  >
                    <span className="block font-mono">{c.name}</span>
                    <span className="block text-[10px] font-normal text-muted-foreground">{c.type.toLowerCase()}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && status !== 'running' ? (
                <tr>
                  <td colSpan={columns.length} className="px-3 py-6 text-center text-muted-foreground">
                    Empty result set.
                  </td>
                </tr>
              ) : (
                rows.map((row, r) => (
                  <tr key={r} className="hover:bg-muted/40">
                    {row.map((cell, i) => (
                      <td
                        key={i}
                        className={cn(
                          'max-w-[28rem] truncate whitespace-nowrap border-b px-3 py-1',
                          columns[i] && isNumericColumn(columns[i]) && 'text-right',
                        )}
                      >
                        <CellView value={cell} />
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
          {result.truncated && (
            <p className="border-t px-3 py-2 text-xs text-muted-foreground">
              Showing the first {formatInt(rows.length)} rows. Raise “Max rows” or add a LIMIT/WHERE to see others.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
