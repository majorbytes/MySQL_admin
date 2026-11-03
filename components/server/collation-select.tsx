'use client';
import { useMemo } from 'react';
import type { CollationInfo } from '@/lib/server/info';
import { cn } from '@/lib/utils';

/**
 * Native <select> grouped by charset (phpMyAdmin style). Native is deliberate: hundreds of
 * collations with type-ahead and optgroups are exactly what the browser control does well.
 */
export function CollationSelect({
  collations,
  value,
  onChange,
  allowEmpty,
  className,
  id,
  ...rest
}: {
  collations: CollationInfo[];
  value: string;
  onChange: (v: string) => void;
  allowEmpty?: string;
  className?: string;
  id?: string;
  'aria-label'?: string;
}) {
  const groups = useMemo(() => {
    const m = new Map<string, CollationInfo[]>();
    for (const c of collations) m.set(c.charset, [...(m.get(c.charset) ?? []), c]);
    return [...m];
  }, [collations]);
  return (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn('h-8 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring', className)}
      {...rest}
    >
      {allowEmpty !== undefined && <option value="">{allowEmpty}</option>}
      {groups.map(([charset, list]) => (
        <optgroup key={charset} label={charset}>
          {list.map((c) => (
            <option key={c.collation} value={c.collation}>
              {c.collation}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
