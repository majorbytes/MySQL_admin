'use client';
import { useActionState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { connectAction } from '@/app/actions/connection';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { HelpTip } from '@/components/help/help-tip';

export function ConnectForm() {
  const [state, action, pending] = useActionState(connectAction, null);

  const fieldError = (name: string) => (state && !state.ok ? state.fieldErrors?.[name]?.[0] : undefined);

  return (
    <Card className="w-full max-w-md">
      <CardHeader>
        <CardTitle>Connect to MySQL / MariaDB</CardTitle>
        <CardDescription>Credentials are encrypted into an httpOnly session cookie.</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={action} className="space-y-4" noValidate>
          {state && !state.ok && !state.fieldErrors && (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>{state.error}</AlertDescription>
            </Alert>
          )}
          <div className="grid grid-cols-[1fr_6rem] gap-3">
            <Field label="Host" name="host" defaultValue="localhost" error={fieldError('host')} autoComplete="off" />
            <Field label="Port" name="port" defaultValue="3306" inputMode="numeric" error={fieldError('port')} />
          </div>
          <Field label="User" name="user" autoComplete="username" error={fieldError('user')} />
          <Field label="Password" name="password" type="password" autoComplete="current-password" error={fieldError('password')} />
          <div className="flex items-center gap-2">
            <Checkbox id="ssl" name="ssl" />
            <Label htmlFor="ssl" className="font-normal">Require TLS</Label>
            <HelpTip label="Require TLS" href="/help/getting-started#signing-in">
              Encrypts the connection between MySQL Admin and the database server, and refuses to connect if the server doesn&apos;t support TLS. Recommended when the database is on another machine.
            </HelpTip>
          </div>
          <Button type="submit" className="w-full" disabled={pending}>
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
            {pending ? 'Connecting…' : 'Connect'}
          </Button>
        </form>
      </CardContent>
    </Card>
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
