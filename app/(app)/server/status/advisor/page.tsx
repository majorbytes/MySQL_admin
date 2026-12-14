import Link from 'next/link';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { getGlobal } from '@/lib/server/info';
import { runAdvisor, type RuleResult } from '@/lib/server/advisor';
import { Notice, Page } from '@/components/pma/panel';
import { StatusSubnav } from '@/components/server/status-subnav';
import { HelpTip } from '@/components/help/help-tip';

export const dynamic = 'force-dynamic';

function FindingCard({ r }: { r: RuleResult }) {
  const f = r.finding!;
  const warn = f.severity === 'warning';
  return (
    <li className="pma-panel" data-rule={r.id}>
      <h3 className="pma-panel-head">
        {warn ? (
          <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden />
        ) : (
          <Info className="h-4 w-4 text-link" aria-hidden />
        )}
        <span className="sr-only">{warn ? 'Warning:' : 'Notice:'}</span>
        {f.issue}
        <span className="ml-auto text-xs font-normal text-muted-foreground">{r.category}</span>
      </h3>
      <div className="pma-panel-body space-y-1.5 text-[13px]">
        <p>
          <span className="font-medium">Recommendation: </span>
          {f.recommendation}
        </p>
        <p className="text-muted-foreground">
          <span className="font-medium">Justification: </span>
          {f.justification}
        </p>
        {f.variables?.length ? (
          <p>
            <span className="font-medium">Variables: </span>
            {f.variables.map((v, i) => (
              <span key={v}>
                {i > 0 && ', '}
                <Link className="pma-link font-mono" href={`/server/variables?filter=${encodeURIComponent(v)}`}>
                  {v}
                </Link>
              </span>
            ))}
          </p>
        ) : null}
      </div>
    </li>
  );
}

export default async function AdvisorPage() {
  let results: RuleResult[] | null = null;
  let error: string | null = null;
  try {
    const [status, variables] = await Promise.all([getGlobal('STATUS'), getGlobal('VARIABLES')]);
    results = runAdvisor({ status, variables });
  } catch (e) {
    error = (e as Error).message;
  }
  const fired = (results ?? []).filter((r) => r.state === 'fired');
  fired.sort((a, b) => (a.finding!.severity === b.finding!.severity ? 0 : a.finding!.severity === 'warning' ? -1 : 1));
  const passed = (results ?? []).filter((r) => r.state === 'passed');
  const skipped = (results ?? []).filter((r) => r.state === 'skipped');

  return (
    <Page>
      <StatusSubnav />
      <div>
        <h2 className="flex items-center gap-1 text-lg font-semibold">
          Advisor
          <HelpTip label="Help: Advisor" href="/help/monitoring#advisor">
            Rules of thumb applied to the server&apos;s counters since it started. They point at things worth a look; they
            are not orders. Change one setting at a time and watch the effect.
          </HelpTip>
        </h2>
        <p className="text-sm text-muted-foreground">
          Checks the status counters and settings of this server. The counters cover the whole time since the server
          started, so a busy hour can be hidden by quiet days.
        </p>
      </div>
      {error && <Notice>Couldn&apos;t read the server status: {error}</Notice>}
      {results && (
        <>
          <p className="text-sm" data-testid="advisor-summary">
            {fired.filter((r) => r.finding!.severity === 'warning').length} warnings,{' '}
            {fired.filter((r) => r.finding!.severity === 'notice').length} notices, {passed.length} checks passed
            {skipped.length ? `, ${skipped.length} not applicable` : ''}.
          </p>
          {fired.length ? (
            <ul className="flex flex-col gap-3">
              {fired.map((r) => (
                <FindingCard key={r.id} r={r} />
              ))}
            </ul>
          ) : (
            <p className="flex items-center gap-1.5 text-sm">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden /> No problems found.
            </p>
          )}
          <details className="text-[13px]">
            <summary className="cursor-pointer text-link">Checks passed ({passed.length})</summary>
            <ul className="mt-1.5 list-inside list-disc text-muted-foreground">
              {passed.map((r) => (
                <li key={r.id}>{r.name}</li>
              ))}
            </ul>
          </details>
          {skipped.length > 0 && (
            <details className="text-[13px]">
              <summary className="cursor-pointer text-link">Not applicable ({skipped.length})</summary>
              <p className="mt-1 text-muted-foreground">Too little activity yet, or the setting doesn&apos;t exist on this server.</p>
              <ul className="mt-1 list-inside list-disc text-muted-foreground">
                {skipped.map((r) => (
                  <li key={r.id}>{r.name}</li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </Page>
  );
}
