'use client';
import { Popover } from 'radix-ui';
import { CircleHelp, ExternalLink } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * phpMyAdmin-style (?) next to an option: a short explanation in a popover,
 * with a link to the full help topic (opens in a new tab so work isn't lost).
 */
export function HelpTip({
  label,
  children,
  href,
  className,
}: {
  /** what the tip is about, for screen readers: "Help: Read-only" */
  label: string;
  children: React.ReactNode;
  /** e.g. "/help/sql#the-sql-editor" */
  href?: string;
  className?: string;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger
        type="button"
        aria-label={`Help: ${label}`}
        className={cn(
          'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:text-link focus-visible:ring-2 focus-visible:ring-ring',
          className,
        )}
      >
        <CircleHelp className="h-3.5 w-3.5" aria-hidden />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="z-[60] max-w-72 rounded-md border bg-popover p-3 text-[13px] leading-snug text-popover-foreground shadow-lg outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0"
        >
          <p className="mb-1 font-semibold">{label}</p>
          <div className="text-muted-foreground">{children}</div>
          {href && (
            <a href={href} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-link hover:underline">
              Learn more <ExternalLink className="h-3 w-3" aria-hidden />
            </a>
          )}
          <Popover.Arrow className="fill-popover" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
