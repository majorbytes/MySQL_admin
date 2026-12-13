'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';
import { ArrowLeft, Eye, Loader2 } from 'lucide-react';
import { saveViewAction } from '@/app/actions/views';
import { SqlEditor } from '@/components/query/sql-editor';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Panel } from '@/components/pma/panel';
import { HelpTip } from '@/components/help/help-tip';
import { cn } from '@/lib/utils';
import { CHECK_OPTIONS, VIEW_ALGORITHMS, ViewSchema, viewSql, type ViewDef } from '@/lib/schema/views';

const enc = encodeURIComponent;
const selectCls = 'h-8 rounded-md border bg-background px-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';

function Row({ label, htmlFor, children }: { label: React.ReactNode; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="grid items-center gap-1.5 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-3">
      <Label htmlFor={htmlFor} className="inline-flex items-center gap-1 text-[13px] sm:justify-end">{label}</Label>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

/** phpMyAdmin's "Create view" dialog as a page: Create view, or Edit view (?edit=name). */
export function ViewForm({ database, initial, edit, schema }: { database: string; initial?: ViewDef; edit?: string; schema?: Record<string, string[]> }) {
  const router = useRouter();
  const [v, setV] = useState<ViewDef>(
    initial ?? { name: '', orReplace: false, algorithm: 'UNDEFINED', definer: '', security: 'DEFINER', columns: '', select: 'SELECT ', checkOption: 'NONE' },
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof ViewDef>(k: K, val: ViewDef[K]) => setV((x) => ({ ...x, [k]: val }));
  const parsed = ViewSchema.safeParse(edit ? { ...v, orReplace: true } : v);
  const sql = parsed.success ? viewSql(parsed.data) : null;
  const noop = useCallback(() => {}, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!sql) return;
    setPending(true);
    setError(null);
    try {
      const r = await saveViewAction({ database, edit, view: v }, false);
      if (!r.ok) setError(r.error);
      else router.push(`/db/${enc(database)}/tables/${enc(String(v.name).trim())}/structure?view=${edit ? 'saved' : 'created'}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={save} className="flex max-w-5xl flex-col gap-4">
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-normal">{edit ? <>Edit view <span className="font-mono">{edit}</span></> : 'Create view'}</h1>
        <Link href={edit ? `/db/${enc(database)}/tables/${enc(edit)}/structure` : `/db/${enc(database)}`} className="pma-link ml-auto inline-flex items-center gap-1 text-sm">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden /> Back
        </Link>
      </div>
      <Panel title="Details" icon={<Eye className="h-4 w-4" aria-hidden />} bodyClassName="space-y-2.5">
        <Row label="CREATE VIEW">
          {edit ? (
            <span className="text-[13px] text-muted-foreground">OR REPLACE: the view is replaced in one step.</span>
          ) : (
            <label className="flex items-center gap-2 text-[13px]">
              <Checkbox checked={v.orReplace} onCheckedChange={(c) => set('orReplace', c === true)} /> OR REPLACE
            </label>
          )}
        </Row>
        <Row
          label={
            <>
              Algorithm
              <HelpTip label="View algorithm" href="/help/databases#views">
                MERGE folds the view into the query that uses it (fast, and the view stays updatable). TEMPTABLE materializes
                the result first (needed for GROUP BY / DISTINCT, never updatable). UNDEFINED lets the server choose.
              </HelpTip>
            </>
          }
          htmlFor="vw-alg"
        >
          <select id="vw-alg" value={v.algorithm} onChange={(e) => set('algorithm', e.target.value as ViewDef['algorithm'])} className={cn(selectCls, 'w-44')}>
            {VIEW_ALGORITHMS.map((a) => <option key={a}>{a}</option>)}
          </select>
        </Row>
        <Row label="Definer" htmlFor="vw-def">
          <Input id="vw-def" value={v.definer} onChange={(e) => set('definer', e.target.value)} placeholder="user@host (empty: you)" className="h-8 w-64 font-mono text-[13px]" />
        </Row>
        <Row label="SQL security" htmlFor="vw-sec">
          <select id="vw-sec" value={v.security} onChange={(e) => set('security', e.target.value as ViewDef['security'])} className={cn(selectCls, 'w-44')}>
            <option>DEFINER</option>
            <option>INVOKER</option>
          </select>
        </Row>
        <Row label="VIEW name" htmlFor="vw-name">
          <Input id="vw-name" value={v.name} onChange={(e) => set('name', e.target.value)} disabled={!!edit} className="h-8 w-64 font-mono text-[13px]" maxLength={64} autoComplete="off" />
          {edit && <span className="text-xs text-muted-foreground">Rename it under Operations.</span>}
        </Row>
        <Row label="Column names" htmlFor="vw-cols">
          <Input id="vw-cols" value={v.columns} onChange={(e) => set('columns', e.target.value)} placeholder="optional, comma separated" className="h-8 w-full font-mono text-[13px]" />
        </Row>
        <div className="space-y-1.5">
          <Label className="text-[13px]">AS</Label>
          <div className="h-56 overflow-hidden rounded-md border" data-testid="view-select">
            <SqlEditor value={v.select} onChange={(val) => set('select', val)} onRun={noop} schema={schema} />
          </div>
          {edit && !initial?.select && <p className="text-xs text-amber-600 dark:text-amber-400">The server didn&apos;t show this view&apos;s definition (you need the SHOW VIEW privilege).</p>}
        </div>
        <Row
          label={
            <>
              WITH CHECK OPTION
              <HelpTip label="Check option" href="/help/databases#views">
                For updatable views: refuses INSERTs and UPDATEs through the view that would produce rows the view
                wouldn&apos;t show. CASCADED also applies the conditions of views this one is built on.
              </HelpTip>
            </>
          }
          htmlFor="vw-chk"
        >
          <select id="vw-chk" value={v.checkOption} onChange={(e) => set('checkOption', e.target.value as ViewDef['checkOption'])} className={cn(selectCls, 'w-44')}>
            {CHECK_OPTIONS.map((a) => <option key={a} value={a}>{a === 'NONE' ? '(none)' : a}</option>)}
          </select>
        </Row>
      </Panel>
      <div className="space-y-1.5">
        <Label className="text-[13px]">SQL that will run</Label>
        <pre className="pma-sql min-h-10 whitespace-pre-wrap">{sql ? `${sql};` : <span className="text-muted-foreground">{parsed.success ? '' : parsed.error.issues[0]?.message}</span>}</pre>
      </div>
      {error && <p role="alert" className="whitespace-pre-wrap rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">{error}</p>}
      <div className="flex justify-end">
        <Button type="submit" disabled={!sql || pending}>
          {pending && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />}
          {edit ? 'Save view' : 'Create view'}
        </Button>
      </div>
    </form>
  );
}
