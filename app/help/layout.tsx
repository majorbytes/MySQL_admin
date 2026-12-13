import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, LifeBuoy } from 'lucide-react';
import { ThemeToggle } from '@/components/theme-toggle';
import { HelpSidebar } from '@/components/help/help-sidebar';

export const metadata: Metadata = { title: { default: 'Help · MySQL Admin', template: '%s · MySQL Admin Help' } };

/** The Help center is public (no sign-in needed), so it can be opened from the sign-in page too. */
export default function HelpLayout({ children }: LayoutProps<'/help'>) {
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-12 max-w-6xl items-center gap-3 px-4">
          <Link href="/help" className="flex items-center gap-2 font-bold tracking-tight">
            <span>
              <span className="text-link">MySQL</span>
              <span className="text-amber-500">Admin</span>
            </span>
            <span className="flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium text-muted-foreground">
              <LifeBuoy className="h-3.5 w-3.5" aria-hidden /> Help
            </span>
          </Link>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle className="h-8 w-8" />
            <Link
              href="/server"
              className="hidden items-center gap-1 rounded-md border px-3 py-1.5 text-[13px] font-medium hover:bg-accent sm:inline-flex"
            >
              Open MySQL Admin <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </div>
        </div>
      </header>
      <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-6 px-4 py-6 md:grid-cols-[14rem_minmax(0,1fr)] md:gap-10">
        <aside className="md:sticky md:top-16 md:self-start">
          <HelpSidebar />
        </aside>
        <main id="help-main" className="min-w-0">
          {children}
        </main>
      </div>
    </div>
  );
}
