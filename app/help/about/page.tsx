import type { Metadata } from 'next';
import { BookText, Bug, Code2, Scale, ShieldCheck } from 'lucide-react';
import { REPO_URL } from '@/lib/help/context';
import pkg from '@/package.json';

export const metadata: Metadata = { title: 'About' };

const clean = (v: string) => v.replace(/^[\^~]/, '');

export default function AboutPage() {
  const links = [
    { href: REPO_URL, icon: Code2, label: 'Source code', desc: 'GitHub repository, README and release history' },
    { href: `${REPO_URL}/issues`, icon: Bug, label: 'Report a problem', desc: 'Open an issue for bugs or feature requests' },
    { href: `${REPO_URL}/security`, icon: ShieldCheck, label: 'Security', desc: 'Report a vulnerability privately (please don’t open a public issue)' },
    { href: `${REPO_URL}/raw/main/docs/Squeal_Admin_User_Guide.pdf`, icon: BookText, label: 'User Guide (PDF)', desc: 'Printable manual with screenshots' },
    { href: `${REPO_URL}/blob/main/LICENSE`, icon: Scale, label: 'MIT License', desc: 'Free to use, copy, modify and distribute' },
  ];
  return (
    <div className="max-w-3xl space-y-8">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight">
          About <span className="text-foreground">Squeal</span><span className="text-amber-500">Admin</span>
        </h1>
        <p className="text-muted-foreground">
          A modern, self-hosted replacement for phpMyAdmin for MySQL and MariaDB. It keeps phpMyAdmin&apos;s familiar
          workflow and adds streaming results, safe schema changes and confirmations that show the exact SQL before
          anything destructive runs.
        </p>
      </header>

      <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 rounded-lg border bg-card p-4 text-sm">
        <dt className="text-muted-foreground">Version</dt>
        <dd className="font-mono">{pkg.version}</dd>
        <dt className="text-muted-foreground">License</dt>
        <dd>MIT © 2026 Allen Warren</dd>
        <dt className="text-muted-foreground">Supports</dt>
        <dd>MySQL 8.x and MariaDB 10.x / 11.x</dd>
        <dt className="text-muted-foreground">Built with</dt>
        <dd>
          Next.js {clean(pkg.dependencies.next)}, React {clean(pkg.dependencies.react)}, TypeScript, Tailwind CSS, shadcn/ui,
          React Query, CodeMirror and mysql2
        </dd>
      </dl>

      <ul className="grid gap-3 sm:grid-cols-2">
        {links.map((l) => (
          <li key={l.label}>
            <a href={l.href} target="_blank" rel="noreferrer" className="flex h-full items-start gap-3 rounded-lg border bg-card p-4 hover:border-link/60">
              <l.icon className="mt-0.5 h-5 w-5 shrink-0 text-link" aria-hidden />
              <span>
                <span className="block font-semibold">{l.label}</span>
                <span className="text-[13px] text-muted-foreground">{l.desc}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>

      <p className="text-[13px] text-muted-foreground">
        MySQL is a trademark of Oracle Corporation. MariaDB is a trademark of MariaDB plc. phpMyAdmin is a project of the
        phpMyAdmin team. Squeal Admin is an independent project and is not affiliated with or endorsed by them.
      </p>
    </div>
  );
}
