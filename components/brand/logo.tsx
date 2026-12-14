import { cn } from '@/lib/utils';

/** The Squeal Admin pig: gray, with a database cylinder for a snout. */
export function PigIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 170 170" className={cn('h-6 w-6 shrink-0', className)} aria-hidden>
      <rect width="170" height="170" rx="38" fill="#111418" />
      <path d="M38 52 L30 20 L66 40 Z" fill="#6b7280" />
      <path d="M132 52 L140 20 L104 40 Z" fill="#6b7280" />
      <circle cx="85" cy="90" r="58" fill="#9ca3af" />
      <circle cx="63" cy="70" r="6" fill="#111418" />
      <circle cx="107" cy="70" r="6" fill="#111418" />
      <rect x="57" y="88" width="56" height="34" fill="#f59e0b" />
      <ellipse cx="85" cy="122" rx="28" ry="9" fill="#d97706" />
      <path d="M57 105 Q85 114 113 105" fill="none" stroke="#d97706" strokeWidth="3" />
      <ellipse cx="85" cy="88" rx="28" ry="9" fill="#fbbf24" />
      <ellipse cx="76" cy="88" rx="4" ry="3.5" fill="#7c3d06" />
      <ellipse cx="94" cy="88" rx="4" ry="3.5" fill="#7c3d06" />
      <path d="M70 136 Q85 146 100 136" fill="none" stroke="#111418" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

/** Icon plus the "SquealAdmin" wordmark. */
export function Logo({ className, iconClassName }: { className?: string; iconClassName?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <PigIcon className={iconClassName} />
      <span>
        <span className="text-foreground">Squeal</span>
        <span className="text-amber-500">Admin</span>
      </span>
    </span>
  );
}
