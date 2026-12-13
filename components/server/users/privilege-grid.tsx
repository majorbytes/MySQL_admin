'use client';
import { useId } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { GROUPS, PRIVILEGE_INFO, groupOf } from '@/lib/server/users-shared';

export interface PrivState {
  privs: string[];
  grantOption: boolean;
}

const triState = (n: number, of: number) => (n === 0 ? false : n === of ? true : ('indeterminate' as const));

/**
 * phpMyAdmin's privilege checkboxes: Data / Structure / Administration fieldsets with a
 * "Check all" per group and overall. Names are the SQL keywords; the description is the tooltip.
 */
export function PrivilegeGrid({
  available,
  value,
  onChange,
  grantOptionLabel = 'GRANT',
  note,
}: {
  available: string[];
  value: PrivState;
  onChange: (v: PrivState) => void;
  grantOptionLabel?: string;
  note?: React.ReactNode;
}) {
  const id = useId();
  const set = new Set(value.privs);
  const ordered = (list: string[]) => available.filter((p) => list.includes(p));
  const toggle = (names: string[], on: boolean) => {
    const next = new Set(set);
    for (const n of names) {
      if (on) next.add(n);
      else next.delete(n);
    }
    onChange({ ...value, privs: ordered([...next]) });
  };
  const all = available.length + 1;
  const checked = set.size + (value.grantOption ? 1 : 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
        <label className="flex items-center gap-1.5 font-medium">
          <Checkbox
            checked={triState(checked, all)}
            onCheckedChange={(v) => onChange({ privs: v === true ? [...available] : [], grantOption: v === true })}
          />
          Check all
        </label>
        <span className="text-muted-foreground">
          {set.size === 0 && !value.grantOption ? 'USAGE (no privileges)' : `${checked} of ${all} selected`}
        </span>
        {note}
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {GROUPS.map((g) => {
          const names = available.filter((p) => groupOf(p) === g);
          const withGrant = g === 'Administration';
          if (!names.length && !withGrant) return null;
          const n = names.filter((p) => set.has(p)).length + (withGrant && value.grantOption ? 1 : 0);
          const of = names.length + (withGrant ? 1 : 0);
          return (
            <fieldset key={g} className="rounded-md border px-3 pb-3 pt-1">
              <legend className="px-1 text-[13px]">
                <label className="flex items-center gap-1.5 font-semibold">
                  <Checkbox
                    checked={triState(n, of)}
                    onCheckedChange={(v) => {
                      const on = v === true;
                      const next = new Set(set);
                      for (const p of names) {
                        if (on) next.add(p);
                        else next.delete(p);
                      }
                      onChange({ privs: ordered([...next]), grantOption: withGrant ? on : value.grantOption });
                    }}
                    aria-label={`Check all ${g} privileges`}
                  />
                  {g}
                </label>
              </legend>
              <ul className="space-y-1">
                {names.map((p) => (
                  <li key={p}>
                    <label className="flex items-start gap-1.5 text-[13px]" title={PRIVILEGE_INFO[p]?.description}>
                      <Checkbox
                        className="mt-0.5"
                        checked={set.has(p)}
                        onCheckedChange={(v) => toggle([p], v === true)}
                        aria-describedby={`${id}-${p.replace(/\s/g, '-')}`}
                      />
                      <span>
                        <span className="font-mono text-xs">{p}</span>
                        <span id={`${id}-${p.replace(/\s/g, '-')}`} className="block text-[11px] leading-snug text-muted-foreground">
                          {PRIVILEGE_INFO[p]?.description}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
                {withGrant && (
                  <li>
                    <label className="flex items-start gap-1.5 text-[13px]">
                      <Checkbox
                        className="mt-0.5"
                        checked={value.grantOption}
                        onCheckedChange={(v) => onChange({ ...value, grantOption: v === true })}
                      />
                      <span>
                        <span className="font-mono text-xs">{grantOptionLabel}</span>
                        <span className="block text-[11px] leading-snug text-muted-foreground">
                          Allows passing these privileges on to other users (WITH GRANT OPTION).
                        </span>
                      </span>
                    </label>
                  </li>
                )}
              </ul>
            </fieldset>
          );
        })}
      </div>
    </div>
  );
}
