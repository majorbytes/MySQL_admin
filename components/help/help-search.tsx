'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { HELP_TOPICS } from '@/lib/help/topics';

interface Hit {
  href: string;
  topic: string;
  title: string;
  snippet: string;
  score: number;
}

const MAX = 12;

function search(q: string): Hit[] {
  const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  if (!words.length) return [];
  const hits: Hit[] = [];
  for (const t of HELP_TOPICS) {
    for (const s of t.sections) {
      const title = s.title.toLowerCase();
      const text = s.text.toLowerCase();
      if (!words.every((w) => title.includes(w) || text.includes(w) || t.title.toLowerCase().includes(w))) continue;
      let score = 0;
      for (const w of words) {
        if (title.includes(w)) score += 10;
        if (t.title.toLowerCase().includes(w)) score += 3;
        score += Math.min(5, text.split(w).length - 1);
      }
      // Snippet around the first word that occurs in the body
      const at = Math.max(0, ...words.map((w) => text.indexOf(w)).filter((i) => i >= 0).slice(0, 1));
      const start = Math.max(0, at - 70);
      const snippet = (start > 0 ? '…' : '') + s.text.slice(start, start + 200) + (start + 200 < s.text.length ? '…' : '');
      hits.push({ href: `/help/${t.slug}#${s.id}`, topic: t.title, title: s.title, snippet, score });
    }
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, MAX);
}

function Highlight({ text, words }: { text: string; words: string[] }) {
  if (!words.length) return <>{text}</>;
  const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return (
    <>
      {text.split(re).map((part, i) =>
        i % 2 ? (
          <mark key={i} className="rounded-sm bg-amber-400/30 px-0.5 text-inherit">
            {part}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  );
}

/** Help center search. The query lives in the URL (?q=) so results can be linked and survive Back. */
export function HelpSearch({ autoFocus = false }: { autoFocus?: boolean }) {
  const params = useSearchParams();
  const router = useRouter();
  const [q, setQ] = useState(params.get('q') ?? '');
  const input = useRef<HTMLInputElement>(null);
  const hits = useMemo(() => search(q), [q]);
  const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 1);

  // "/" focuses the search box, as on most documentation sites
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !el.isContentEditable) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const update = (v: string) => {
    setQ(v);
    router.replace(v.trim() ? `/help?q=${encodeURIComponent(v)}` : '/help', { scroll: false });
  };

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute top-3 left-3.5 h-5 w-5 text-muted-foreground" aria-hidden />
        <input
          ref={input}
          type="search"
          value={q}
          onChange={(e) => update(e.target.value)}
          autoFocus={autoFocus}
          placeholder="Search help, e.g. “export csv” or “foreign key”"
          aria-label="Search help"
          aria-controls="help-results"
          className="h-11 w-full rounded-lg border bg-card pr-12 pl-11 text-[15px] shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <kbd className="pointer-events-none absolute top-3 right-3 rounded border px-1.5 font-mono text-[11px] text-muted-foreground">/</kbd>
      </div>
      {q.trim() && (
        <div id="help-results" role="region" aria-live="polite" aria-label="Search results">
          {hits.length === 0 ? (
            <p className="px-1 py-3 text-sm text-muted-foreground">
              No help topics match “{q.trim()}”. Try fewer or different words.
            </p>
          ) : (
            <ul className="divide-y overflow-hidden rounded-lg border bg-card">
              {hits.map((h) => (
                <li key={h.href}>
                  <Link href={h.href} className="block px-4 py-3 outline-none hover:bg-accent focus-visible:bg-accent">
                    <p className="text-xs text-muted-foreground">{h.topic}</p>
                    <p className="font-medium text-link">
                      <Highlight text={h.title} words={words} />
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-[13px] text-muted-foreground">
                      <Highlight text={h.snippet} words={words} />
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
