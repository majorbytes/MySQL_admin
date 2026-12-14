import Link from 'next/link';
import { Suspense } from 'react';
import { BookText, Info } from 'lucide-react';
import { HELP_TOPICS } from '@/lib/help/topics';
import { REPO_URL } from '@/lib/help/context';
import { HelpIcon } from '@/components/help/help-icon';
import { HelpSearch } from '@/components/help/help-search';

export default function HelpHome() {
  return (
    <div className="flex flex-col gap-8">
      <section className="space-y-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">How can we help?</h1>
          <p className="mt-1 text-muted-foreground">
            Search the help, or pick a topic below. Every screen in Squeal Admin also has a <b>Help</b> link that opens the right topic.
          </p>
        </div>
        <Suspense fallback={<div className="h-11 rounded-lg border bg-card" />}>
          <HelpSearch autoFocus />
        </Suspense>
      </section>

      <section aria-labelledby="topics-title" className="space-y-3">
        <h2 id="topics-title" className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
          Topics
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {HELP_TOPICS.map((t) => (
            <li key={t.slug}>
              <Link
                href={`/help/${t.slug}`}
                className="group flex h-full flex-col gap-1.5 rounded-lg border bg-card p-4 outline-none transition-colors hover:border-link/60 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex items-center gap-2 font-semibold">
                  <span className="flex h-7 w-7 items-center justify-center rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400">
                    <HelpIcon name={t.icon} className="h-4 w-4" />
                  </span>
                  <span className="group-hover:text-link">{t.title}</span>
                </span>
                <span className="text-[13px] text-muted-foreground">{t.lede}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="grid gap-3 sm:grid-cols-2">
        <a
          href={`${REPO_URL}/raw/main/docs/Squeal_Admin_User_Guide.pdf`}
          target="_blank"
          rel="noreferrer"
          className="flex items-start gap-3 rounded-lg border bg-card p-4 hover:border-link/60"
        >
          <BookText className="mt-0.5 h-5 w-5 text-link" aria-hidden />
          <span>
            <span className="block font-semibold">User Guide (PDF)</span>
            <span className="text-[13px] text-muted-foreground">The same material as a printable manual with screenshots.</span>
          </span>
        </a>
        <Link href="/help/about" className="flex items-start gap-3 rounded-lg border bg-card p-4 hover:border-link/60">
          <Info className="mt-0.5 h-5 w-5 text-link" aria-hidden />
          <span>
            <span className="block font-semibold">About Squeal Admin</span>
            <span className="text-[13px] text-muted-foreground">Version, license, source code and how to report a problem.</span>
          </span>
        </Link>
      </section>
    </div>
  );
}
