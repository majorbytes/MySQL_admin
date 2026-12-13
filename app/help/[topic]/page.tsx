import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { HELP_TOPICS, getTopic } from '@/lib/help/topics';
import { HelpIcon } from '@/components/help/help-icon';

export const dynamicParams = false;

export function generateStaticParams() {
  return HELP_TOPICS.map((t) => ({ topic: t.slug }));
}

export async function generateMetadata({ params }: PageProps<'/help/[topic]'>): Promise<Metadata> {
  const t = getTopic((await params).topic);
  return t ? { title: t.title, description: t.lede } : {};
}

export default async function HelpTopicPage({ params }: PageProps<'/help/[topic]'>) {
  const topic = getTopic((await params).topic);
  if (!topic) notFound();
  const i = HELP_TOPICS.indexOf(topic);
  const prev = HELP_TOPICS[i - 1];
  const next = HELP_TOPICS[i + 1];

  return (
    <article className="grid grid-cols-[minmax(0,1fr)] gap-8 xl:grid-cols-[minmax(0,1fr)_12rem]">
      <div className="min-w-0">
        <nav aria-label="Breadcrumb" className="mb-3 text-[13px] text-muted-foreground">
          <Link href="/help" className="hover:text-foreground hover:underline">Help</Link>
          <span aria-hidden> › </span>
          <span>{topic.title}</span>
        </nav>
        <header className="mb-6 border-b pb-5">
          <h1 className="flex items-center gap-3 text-3xl font-bold tracking-tight">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <HelpIcon name={topic.icon} className="h-5 w-5" />
            </span>
            {topic.title}
          </h1>
          <p className="mt-2 text-muted-foreground">{topic.lede}</p>
        </header>

        <div className="help-content">
          {topic.sections.map((s) => (
            <section key={s.id} id={s.id} aria-labelledby={`${s.id}-h`} className="scroll-mt-16">
              <h2 id={`${s.id}-h`}>
                <a href={`#${s.id}`} className="help-anchor">{s.title}</a>
              </h2>
              <div dangerouslySetInnerHTML={{ __html: s.html }} />
            </section>
          ))}
        </div>

        <nav aria-label="More topics" className="mt-10 grid gap-3 border-t pt-6 sm:grid-cols-2">
          {prev ? (
            <Link href={`/help/${prev.slug}`} className="rounded-lg border p-3 hover:border-link/60">
              <span className="flex items-center gap-1 text-xs text-muted-foreground"><ChevronLeft className="h-3.5 w-3.5" aria-hidden /> Previous</span>
              <span className="font-medium text-link">{prev.title}</span>
            </Link>
          ) : <span />}
          {next && (
            <Link href={`/help/${next.slug}`} className="rounded-lg border p-3 text-right hover:border-link/60">
              <span className="flex items-center justify-end gap-1 text-xs text-muted-foreground">Next <ChevronRight className="h-3.5 w-3.5" aria-hidden /></span>
              <span className="font-medium text-link">{next.title}</span>
            </Link>
          )}
        </nav>
      </div>

      {topic.sections.length > 1 && (
        <aside className="hidden xl:block">
          <nav aria-label="On this page" className="sticky top-16 space-y-2 text-[13px]">
            <p className="font-semibold">On this page</p>
            <ul className="space-y-1.5 border-l pl-3">
              {topic.sections.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="text-muted-foreground hover:text-foreground">{s.title}</a>
                </li>
              ))}
            </ul>
          </nav>
        </aside>
      )}
    </article>
  );
}
