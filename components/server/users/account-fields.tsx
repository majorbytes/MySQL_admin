'use client';
import { useState } from 'react';
import { Eye, EyeOff, Wand2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export const selectCls =
  'h-8 rounded-md border bg-background px-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** A row of a phpMyAdmin-style form: label on the left, control on the right. */
export function FormRow({ label, htmlFor, children }: { label: React.ReactNode; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="grid items-center gap-1.5 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-3">
      <label htmlFor={htmlFor} className="text-[13px] font-medium sm:text-right">{label}</label>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

type HostMode = 'any' | 'local' | 'text';
const modeOf = (h: string): HostMode => (h === '%' ? 'any' : h === 'localhost' ? 'local' : 'text');

/** Host name: Any host (%), Local (localhost) or a typed host / IP / pattern. */
export function HostField({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const [mode, setMode] = useState<HostMode>(modeOf(value));
  return (
    <>
      <select
        aria-label="Host name type"
        value={mode}
        onChange={(e) => {
          const m = e.target.value as HostMode;
          setMode(m);
          onChange(m === 'any' ? '%' : m === 'local' ? 'localhost' : '');
        }}
        className={selectCls}
      >
        <option value="any">Any host</option>
        <option value="local">Local</option>
        <option value="text">Use text field</option>
      </select>
      <Input
        id={id}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setMode(modeOf(e.target.value));
        }}
        placeholder="e.g. 10.0.0.% or app.example.com"
        className="h-8 w-64 font-mono text-[13px]"
        autoComplete="off"
        spellCheck={false}
      />
    </>
  );
}

function generatePassword(len = 16) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_.!@#';
  const bytes = new Uint32Array(len);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

export interface PasswordState {
  none: boolean;
  password: string;
  retype: string;
}
export const emptyPassword: PasswordState = { none: false, password: '', retype: '' };

/** Null when valid, else the problem to show. */
export function passwordProblem(p: PasswordState): string | null {
  if (p.none) return null;
  if (!p.password) return 'Enter a password, or choose "No password".';
  if (p.password !== p.retype) return 'The passwords don\'t match.';
  return null;
}

/** Password / Re-type / Generate, like phpMyAdmin's login information block. */
export function PasswordFields({ value, onChange, idPrefix }: { value: PasswordState; onChange: (v: PasswordState) => void; idPrefix: string }) {
  const [show, setShow] = useState(false);
  const [generated, setGenerated] = useState('');
  const mismatch = !value.none && value.retype !== '' && value.password !== value.retype;
  return (
    <>
      <FormRow label="Password" htmlFor={`${idPrefix}-pw`}>
        <select
          aria-label="Password type"
          value={value.none ? 'none' : 'text'}
          onChange={(e) => onChange({ ...value, none: e.target.value === 'none' })}
          className={selectCls}
        >
          <option value="text">Use text field</option>
          <option value="none">No password</option>
        </select>
        <Input
          id={`${idPrefix}-pw`}
          type={show ? 'text' : 'password'}
          value={value.password}
          disabled={value.none}
          onChange={(e) => onChange({ ...value, password: e.target.value })}
          className="h-8 w-64"
          autoComplete="new-password"
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          className="text-muted-foreground hover:text-foreground"
          aria-label={show ? 'Hide password' : 'Show password'}
          disabled={value.none}
        >
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </FormRow>
      <FormRow label="Re-type" htmlFor={`${idPrefix}-pw2`}>
        <Input
          id={`${idPrefix}-pw2`}
          type={show ? 'text' : 'password'}
          value={value.retype}
          disabled={value.none}
          onChange={(e) => onChange({ ...value, retype: e.target.value })}
          className="h-8 w-64"
          autoComplete="new-password"
          aria-invalid={mismatch}
        />
        {mismatch && <span className="text-xs text-destructive">Passwords don&apos;t match</span>}
      </FormRow>
      <FormRow label="Generate password">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8"
          disabled={value.none}
          onClick={() => {
            const p = generatePassword();
            setGenerated(p);
            onChange({ none: false, password: p, retype: p });
          }}
        >
          <Wand2 className="mr-1 h-3.5 w-3.5" aria-hidden /> Generate
        </Button>
        {generated && (
          <code className="select-all rounded border bg-muted px-2 py-1 font-mono text-xs" aria-label="Generated password">
            {generated}
          </code>
        )}
        {generated && <span className="text-xs text-muted-foreground">Copy it now: it isn&apos;t shown again.</span>}
      </FormRow>
    </>
  );
}
