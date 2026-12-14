'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactCodeMirrorRef } from '@uiw/react-codemirror';
import { AlertTriangle, Eraser, History, Loader2, Play, Square } from 'lucide-react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useQueryRunner } from '@/hooks/use-query-runner';
import { splitStatements } from '@/lib/query/split-statements';
import { findDangerous } from '@/lib/query/client-utils';
import { loadDraft, loadHistory, pushHistory, saveDraft, type HistoryEntry } from '@/lib/query/history';
import { SqlEditor } from './sql-editor';
import { StatementResult } from './statement-result';
import { HelpTip } from '@/components/help/help-tip';
import { Bookmarks } from './bookmarks';

const MAX_ROWS = [100, 500, 1_000, 5_000] as const;
const TIMEOUTS = [
  { ms: 30_000, label: '30 s' },
  { ms: 300_000, label: '5 min' },
  { ms: 1_800_000, label: '30 min' },
] as const;

interface Props {
  /** null = server level (no default database: qualify names as db.table) */
  database: string | null;
  /** Used to remember the editor draft per page (e.g. "db:shop" or "table:shop.customers") */
  draftKey: string;
  initialSql?: string;
  schema?: Record<string, string[]>;
  defaultTable?: string;
  /** phpMyAdmin's quick-fill buttons (SELECT *, INSERT, UPDATE…) above the editor */
  templates?: { label: string; sql: string }[];
  /** Column list beside the editor; clicking a name inserts it at the cursor */
  columns?: string[];
  /** Start from initialSql even if a saved draft exists (e.g. "Edit" from Browse) */
  preferInitial?: boolean;
  /** Run initialSql once when the page opens (Database › Query "Submit query") */
  autoRun?: boolean;
}

export function QueryRunner({ database, draftKey, initialSql = '', schema, defaultTable, templates, columns, preferInitial = false, autoRun = false }: Props) {
  const [sql, setSql] = useState(initialSql);
  const [readOnly, setReadOnly] = useState(false);
  const [stopOnError, setStopOnError] = useState(true);
  const [maxRows, setMaxRows] = useState<number>(1_000);
  const [timeoutMs, setTimeoutMs] = useState<number>(300_000);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [confirm, setConfirm] = useState<{ sql: string; statements: string[] } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const editorRef = useRef<ReactCodeMirrorRef>(null);
  const { state, run, cancel, clear } = useQueryRunner();
  const running = state.status === 'running';

  // Restore draft + history after mount (localStorage is client-only)
  useEffect(() => {
    const draft = preferInitial ? null : loadDraft(draftKey);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration from localStorage
    if (draft) setSql(draft);
    setHistory(loadHistory(database ?? ''));
  }, [draftKey, database, preferInitial]);

  useEffect(() => {
    const t = setTimeout(() => saveDraft(draftKey, sql), 400);
    return () => clearTimeout(t);
  }, [draftKey, sql]);

  // Live elapsed timer while running
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [running]);

  const start = useCallback(
    (text: string) => {
      setHistory(pushHistory(database ?? '', text));
      void run(text, { database, readOnly, maxRows, timeoutMs, stopOnError });
    },
    [database, readOnly, maxRows, timeoutMs, stopOnError, run],
  );

  /** Runs text, asking first when it contains statements that change many rows. */
  const runText = useCallback(
    (text: string) => {
      if (running || !text) return;
      let statements: string[] = [];
      try {
        statements = splitStatements(text);
      } catch {
        // Let the server report the parse error
      }
      const dangerous = readOnly ? [] : findDangerous(statements);
      if (dangerous.length) setConfirm({ sql: text, statements: dangerous });
      else start(text);
    },
    [running, readOnly, start],
  );

  const execute = useCallback(() => {
    if (running) return;
    // Run only the selection if there is one, otherwise the whole editor
    const view = editorRef.current?.view;
    const sel = view?.state.selection.main;
    const text = (sel && !sel.empty ? view!.state.sliceDoc(sel.from, sel.to) : sql).trim();
    runText(text);
  }, [running, sql, runText]);


  // CodeMirror's keymap captures the handler once; route through a ref so it always sees fresh state
  const executeRef = useRef(execute);
  useEffect(() => {
    executeRef.current = execute;
  }, [execute]);
  const onRun = useCallback(() => executeRef.current(), []);

  // Run once on arrival (guarded so React's double effects in development don't run it twice)
  const autoRan = useRef(false);
  useEffect(() => {
    if (!autoRun || autoRan.current || !initialSql.trim()) return;
    autoRan.current = true;
    runText(initialSql.trim());
  }, [autoRun, initialSql, runText]);

  const elapsed =
    running && state.startedAt ? now - state.startedAt : state.elapsedMs;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {templates && templates.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {templates.map((t) => (
            <Button key={t.label} type="button" variant="outline" size="sm" className="h-7 px-2.5 text-xs" disabled={running} onClick={() => setSql(t.sql)}>
              {t.label}
            </Button>
          ))}
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2.5 text-xs" disabled={running} onClick={() => setSql('')}>
            Clear
          </Button>
        </div>
      )}
      <div className="flex gap-3">
        <div className="h-56 min-h-28 min-w-0 flex-1 resize-y overflow-hidden rounded-md border focus-within:ring-2 focus-within:ring-ring/50">
          <SqlEditor ref={editorRef} value={sql} onChange={setSql} onRun={onRun} schema={schema} defaultTable={defaultTable} />
        </div>
        {columns && columns.length > 0 && (
          <div className="hidden w-48 shrink-0 flex-col rounded-md border md:flex">
            <p className="border-b bg-panel-head px-2 py-1 text-xs font-medium">Columns</p>
            <ul className="h-[12.5rem] overflow-auto py-1 font-mono text-xs" aria-label="Columns (click to insert)">
              {columns.map((c) => (
                <li key={c}>
                  <button
                    type="button"
                    className="w-full truncate px-2 py-0.5 text-left hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                    title={`Insert \`${c}\``}
                    onClick={() => {
                      const view = editorRef.current?.view;
                      if (!view) return;
                      const text = '`' + c.replace(/`/g, '``') + '`';
                      view.dispatch(view.state.replaceSelection(text));
                      view.focus();
                    }}
                  >
                    {c}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {running ? (
          <Button variant="destructive" onClick={() => void cancel()}>
            <Square className="mr-1 h-4 w-4" aria-hidden /> Cancel
          </Button>
        ) : (
          <Button onClick={execute} disabled={!sql.trim()}>
            <Play className="mr-1 h-4 w-4" aria-hidden /> Run
            <kbd className="ml-2 rounded bg-primary-foreground/20 px-1 text-[10px]">Ctrl+Enter</kbd>
          </Button>
        )}

        <div className="flex items-center gap-2">
          <Checkbox id="ro" checked={readOnly} onCheckedChange={(v) => setReadOnly(v === true)} disabled={running} />
          <Label htmlFor="ro" className="font-normal">Read-only</Label>
          <HelpTip label="Read-only" href="/help/sql#the-sql-editor">
            Runs the script in a read-only transaction: any statement that would change data fails. Safe for exploring production data.
          </HelpTip>
        </div>
        <div className="flex items-center gap-2">
          <Checkbox id="soe" checked={stopOnError} onCheckedChange={(v) => setStopOnError(v === true)} disabled={running} />
          <Label htmlFor="soe" className="font-normal">Stop on error</Label>
          <HelpTip label="Stop on error" href="/help/sql#the-sql-editor">
            Stops at the first statement that fails. Clear it to keep going with the remaining statements.
          </HelpTip>
        </div>

        <div className="flex items-center gap-2">
          <Label htmlFor="maxrows" className="font-normal text-muted-foreground">Max rows</Label>
          <Select value={String(maxRows)} onValueChange={(v) => setMaxRows(Number(v))} disabled={running}>
            <SelectTrigger id="maxrows" className="h-8 w-24"><SelectValue /></SelectTrigger>
            <SelectContent>
              {MAX_ROWS.map((n) => <SelectItem key={n} value={String(n)}>{n.toLocaleString()}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="timeout" className="font-normal text-muted-foreground">Timeout</Label>
          <Select value={String(timeoutMs)} onValueChange={(v) => setTimeoutMs(Number(v))} disabled={running}>
            <SelectTrigger id="timeout" className="h-8 w-24"><SelectValue /></SelectTrigger>
            <SelectContent>
              {TIMEOUTS.map((t) => <SelectItem key={t.ms} value={String(t.ms)}>{t.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        <Bookmarks
          database={database}
          sql={sql}
          disabled={running}
          onLoad={setSql}
          onRun={(text) => {
            setSql(text);
            runText(text.trim());
          }}
        />

        <Select
          value=""
          onValueChange={(v) => {
            const entry = history[Number(v)];
            if (entry) setSql(entry.sql);
          }}
          disabled={running || history.length === 0}
        >
          <SelectTrigger className="h-8 w-36" aria-label="Query history">
            <History className="h-4 w-4" aria-hidden />
            <SelectValue placeholder="History" />
          </SelectTrigger>
          <SelectContent className="max-w-[min(40rem,90vw)]">
            {history.map((h, i) => (
              <SelectItem key={h.at + ':' + i} value={String(i)} className="font-mono text-xs">
                <span className="block max-w-[36rem] truncate">{h.sql.replace(/\s+/g, ' ')}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="ml-auto flex items-center gap-3 text-sm text-muted-foreground" aria-live="polite">
          {running && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {elapsed != null && (
            <span className="tabular-nums">
              {running ? 'Running' : state.status === 'cancelled' ? 'Cancelled after' : 'Finished in'}{' '}
              {(elapsed / 1000).toFixed(elapsed < 10_000 ? 2 : 1)} s
            </span>
          )}
          {!running && state.status !== 'idle' && (
            <Button variant="ghost" size="sm" onClick={clear} aria-label="Clear results">
              <Eraser className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      {state.error && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}

      <div className="min-h-0 flex-1 space-y-3 overflow-auto pb-2">
        {state.status === 'idle' && (
          <p className="text-sm text-muted-foreground">
            Write SQL above and press <kbd className="rounded border px-1 text-xs">Ctrl+Enter</kbd>. Select part of the
            text to run only that part. Statements run in order on one connection, so <code>SET @x</code> and temporary
            tables carry over within a run.
          </p>
        )}
        {state.statements.map((r) => (
          <StatementResult key={`${r.index}:${r.set}`} result={r} showSql={state.statements.length > 1 || r.status === 'error'} />
        ))}
        {state.status === 'cancelled' && (
          <p className="text-sm text-muted-foreground">Query cancelled.</p>
        )}
      </div>

      <AlertDialog open={!!confirm} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Run destructive statement{confirm && confirm.statements.length > 1 ? 's' : ''}?</AlertDialogTitle>
            <AlertDialogDescription>
              This will run against <span className="font-mono font-medium">{database ?? 'the server'}</span> and can&apos;t be undone:
            </AlertDialogDescription>
          </AlertDialogHeader>
          <pre className="max-h-48 overflow-auto rounded-md bg-muted p-3 text-xs whitespace-pre-wrap">
            {confirm?.statements.join(';\n\n')}
          </pre>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => {
                if (confirm) start(confirm.sql);
                setConfirm(null);
              }}
            >
              Run anyway
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
