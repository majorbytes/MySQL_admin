'use client';
import { useActionState, useEffect, useState, useTransition } from 'react';
import { AlertTriangle, ArrowRight, Loader2, Server, Star, Trash2 } from 'lucide-react';
import { connectAction, switchServerAction } from '@/app/actions/connection';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { HelpTip } from '@/components/help/help-tip';
import type { PresetInfo } from '@/components/shell/server-switcher';
import { loadSavedServers, removeSavedServer, setPendingServer, type SavedServer } from '@/lib/saved-servers';
import type { SessionInfo } from '@/lib/db/types';

interface Prefill {
  host: string;
  port: number;
  user: string;
  ssl: boolean;
  label: string;
}

const hostLabel = (h: { host: string; port: number }) => (h.port === 3306 ? h.host : `${h.host}:${h.port}`);

export function ConnectForm({
  presets = [], sessions = [], initialPreset, initialSaved, adding = false,
}: {
  presets?: PresetInfo[];
  sessions?: SessionInfo[];
  initialPreset?: string;
  initialSaved?: string;
  adding?: boolean;
}) {
  const [state, action, pending] = useActionState(connectAction, null);
  const [saved, setSaved] = useState<SavedServer[]>([]);
  const [choice, setChoice] = useState(initialPreset ? `p:${initialPreset}` : initialSaved ? `s:${initialSaved}` : '');
  const [prefill, setPrefill] = useState<Prefill | null>(() => {
    const p = presets.find((x) => x.id === initialPreset);
    return p ? { host: p.host, port: p.port, ssl: p.ssl, user: '', label: p.label } : null;
  });
  const [remember, setRemember] = useState(false);
  const [switching, startSwitch] = useTransition();
  const [switchError, setSwitchError] = useState<string | null>(null);

  useEffect(() => {
    const list = loadSavedServers();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is client-only
    setSaved(list);
    const s = list.find((x) => x.id === initialSaved);
    if (s) setPrefill({ host: s.host, port: s.port, user: s.user, ssl: s.ssl, label: s.label });
  }, [initialSaved]);

  const choose = (v: string) => {
    setChoice(v);
    if (!v) return setPrefill({ host: '', port: 3306, user: '', ssl: false, label: '' });
    const [kind, id] = [v.slice(0, 1), v.slice(2)];
    const p = kind === 'p' ? presets.find((x) => x.id === id) : null;
    const s = kind === 's' ? saved.find((x) => x.id === id) : null;
    if (p) setPrefill({ host: p.host, port: p.port, ssl: p.ssl, user: '', label: p.label });
    if (s) setPrefill({ host: s.host, port: s.port, ssl: s.ssl, user: s.user, label: s.label });
  };

  const fieldError = (name: string) => (state && !state.ok ? state.fieldErrors?.[name]?.[0] : undefined);
  const others = sessions.filter((s) => !s.active || adding);
  const formKey = JSON.stringify(prefill);
  const chosenSaved = choice.startsWith('s:') ? saved.find((x) => x.id === choice.slice(2)) : null;

  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      {others.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">You are signed in to</CardTitle>
            <CardDescription>Switch without entering the password again.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-1.5">
            {others.map((s) => (
              <button
                key={s.id}
                type="button"
                disabled={switching}
                onClick={() =>
                  startSwitch(async () => {
                    const r = await switchServerAction(s.id);
                    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- full reload on purpose: cached data belongs to the old server
                    if (r.ok) window.location.assign('/server');
                    else setSwitchError(r.error);
                  })
                }
                className="flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm hover:bg-accent disabled:opacity-60"
                aria-label={`Switch to ${s.user}@${hostLabel(s)}`}
              >
                <Server className="h-4 w-4 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 truncate">
                  <span className="text-muted-foreground">{s.user}@</span>
                  {hostLabel(s)}
                </span>
                {s.active && <span className="text-xs text-muted-foreground">current</span>}
                <ArrowRight className="h-4 w-4 text-muted-foreground" aria-hidden />
              </button>
            ))}
            {switchError && <p role="alert" className="text-xs text-destructive">{switchError}</p>}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{adding ? 'Sign in to another server' : 'Connect to MySQL / MariaDB'}</CardTitle>
          <CardDescription>Credentials are encrypted into an httpOnly session cookie.</CardDescription>
        </CardHeader>
        <CardContent>
          {(presets.length > 0 || saved.length > 0) && (
            <div className="mb-4 space-y-1.5">
              <Label htmlFor="server-choice">Server</Label>
              <div className="flex gap-2">
                <select
                  id="server-choice"
                  value={choice}
                  onChange={(e) => choose(e.target.value)}
                  className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">Enter host and port…</option>
                  {presets.length > 0 && (
                    <optgroup label="Servers">
                      {presets.map((p) => (
                        <option key={p.id} value={`p:${p.id}`}>{p.label} ({hostLabel(p)})</option>
                      ))}
                    </optgroup>
                  )}
                  {saved.length > 0 && (
                    <optgroup label="Saved in this browser">
                      {saved.map((s) => (
                        <option key={s.id} value={`s:${s.id}`}>{s.label} ({s.user}@{hostLabel(s)})</option>
                      ))}
                    </optgroup>
                  )}
                </select>
                {chosenSaved && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 text-destructive"
                    aria-label={`Forget ${chosenSaved.label}`}
                    title="Forget this saved server"
                    onClick={() => {
                      setSaved(removeSavedServer(chosenSaved.id));
                      choose('');
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          )}
          <form
            key={formKey}
            action={action}
            className="space-y-4"
            noValidate
            onSubmit={(e) => {
              const f = new FormData(e.currentTarget);
              const host = String(f.get('host') ?? '').trim();
              const user = String(f.get('user') ?? '');
              setPendingServer(
                remember && host && user
                  ? {
                      label: String(f.get('label') ?? '').trim() || `${user}@${host}`,
                      host,
                      port: Number(f.get('port')) || 3306,
                      user,
                      ssl: f.get('ssl') === 'on',
                    }
                  : null,
              );
            }}
          >
            {state && !state.ok && !state.fieldErrors && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertDescription>{state.error}</AlertDescription>
              </Alert>
            )}
            <div className="grid grid-cols-[1fr_6rem] gap-3">
              <Field label="Host" name="host" defaultValue={prefill?.host ?? 'localhost'} error={fieldError('host')} autoComplete="off" />
              <Field label="Port" name="port" defaultValue={String(prefill?.port ?? 3306)} inputMode="numeric" error={fieldError('port')} />
            </div>
            <Field label="User" name="user" defaultValue={prefill?.user ?? ''} autoComplete="username" error={fieldError('user')} autoFocus={!!prefill && !prefill.user} />
            <Field label="Password" name="password" type="password" autoComplete="current-password" error={fieldError('password')} autoFocus={!!prefill?.user} />
            <div className="flex items-center gap-2">
              <Checkbox id="ssl" name="ssl" defaultChecked={prefill?.ssl ?? false} />
              <Label htmlFor="ssl" className="font-normal">Require TLS</Label>
              <HelpTip label="Require TLS" href="/help/getting-started#signing-in">
                Encrypts the connection between Squeal Admin and the database server, and refuses to connect if the server doesn&apos;t support TLS. Recommended when the database is on another machine.
              </HelpTip>
            </div>
            <div className="space-y-2 rounded-md border border-dashed p-2.5">
              <div className="flex items-center gap-2">
                <Checkbox id="remember" checked={remember} onCheckedChange={(v) => setRemember(v === true)} />
                <Label htmlFor="remember" className="inline-flex items-center gap-1 font-normal">
                  <Star className="h-3.5 w-3.5 text-muted-foreground" aria-hidden /> Remember this server in this browser
                </Label>
                <HelpTip label="Saved servers" href="/help/getting-started#switching-servers">
                  Saves the host, port, user and TLS setting (never the password) so you can pick the server from the list next
                  time. It is saved once the sign-in succeeds.
                </HelpTip>
              </div>
              {remember && (
                <Input name="label" aria-label="Name for this server" placeholder="Name, e.g. Production" defaultValue={prefill?.label ?? ''} className="h-8" maxLength={60} />
              )}
            </div>
            <Button type="submit" className="w-full" disabled={pending}>
              {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
              {pending ? 'Connecting…' : 'Connect'}
            </Button>
            {adding && sessions.length > 0 && (
              <p className="text-center text-xs text-muted-foreground">
                You stay signed in to your other servers (up to 6 at once). <a href="/server" className="text-link hover:underline">Cancel</a>
              </p>
            )}
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

function Field({ label, name, error, ...props }: { label: string; name: string; error?: string } & React.ComponentProps<'input'>) {
  const errId = `${name}-error`;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={name}>{label}</Label>
      <Input id={name} name={name} aria-invalid={!!error} aria-describedby={error ? errId : undefined} {...props} />
      {error && <p id={errId} className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
