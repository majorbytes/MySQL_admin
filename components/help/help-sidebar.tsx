'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Info } from 'lucide-react';
import { HELP_TOPICS } from '@/lib/help/topics';
import { cn } from '@/lib/utils';
import { HelpIcon } from './help-icon';

const item =
  'flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring';

/** Topic list for the Help center (left column on wide screens, a scrolling strip on narrow ones). */
export function HelpSidebar() {
  const pathname = usePathname();
  const links = [
    ...HELP_TOPICS.map((t) => ({ href: `/help/${t.slug}`, label: t.title, icon: <HelpIcon name={t.icon} className="h-4 w-4 shrink-0" /> })),
    { href: '/help/about', label: 'About Squeal Admin', icon: <Info className="h-4 w-4 shrink-0" aria-hidden /> },
  ];
  return (
    <nav aria-label="Help topics">
      <ul className="flex gap-1 overflow-x-auto pb-1 md:flex-col md:overflow-visible md:pb-0">
        {links.map((l) => {
          const on = pathname === l.href;
          return (
            <li key={l.href} className="shrink-0">
              <Link
                href={l.href}
                aria-current={on ? 'page' : undefined}
                className={cn(item, on ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground hover:text-foreground')}
              >
                {l.icon}
                <span className="whitespace-nowrap md:whitespace-normal">{l.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
