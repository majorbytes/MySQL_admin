'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

const ITEMS = [
  { href: '/server/status', label: 'Server' },
  { href: '/server/status/processes', label: 'Processes' },
  { href: '/server/status/monitor', label: 'Monitor' },
  { href: '/server/status/advisor', label: 'Advisor' },
  { href: '/server/status/all', label: 'All status variables' },
];

/** The pill row under Status (Server · Processes · Monitor · Advisor · All status variables). */
export function StatusSubnav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Status sections" className="flex flex-wrap gap-1.5">
      {ITEMS.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          aria-current={pathname === i.href ? 'page' : undefined}
          className={cn(
            'rounded-full border px-3 py-1 text-[13px] font-medium text-link hover:bg-accent',
            pathname === i.href && 'bg-background text-foreground shadow-sm',
          )}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
