import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { cn } from '@/lib/utils';

/** phpMyAdmin "fieldset + legend" box. */
export function Panel({
  title,
  icon,
  footer,
  className,
  bodyClassName,
  children,
  id,
}: {
  title: React.ReactNode;
  icon?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
  id?: string;
}) {
  const headingId = id ? `${id}-title` : undefined;
  return (
    <section id={id} aria-labelledby={headingId} className={cn('pma-panel', className)}>
      <h2 id={headingId} className="pma-panel-head">
        {icon}
        {title}
      </h2>
      <div className={cn('pma-panel-body', bodyClassName)}>{children}</div>
      {footer && <div className="pma-panel-foot">{footer}</div>}
    </section>
  );
}

/** Page wrapper with phpMyAdmin's padding and vertical rhythm. */
export function Page({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('flex flex-col gap-4 p-4', className)}>{children}</div>;
}

export function PageTitle({ children }: { children: React.ReactNode }) {
  return <h1 className="text-2xl font-normal text-muted-foreground">{children}</h1>;
}

/** Green "query ran" box with the SQL that was executed, like phpMyAdmin after any action. */
export function SuccessMessage({ message, sql, onDismiss }: { message: React.ReactNode; sql?: string | string[]; onDismiss?: () => void }) {
  const text = Array.isArray(sql) ? sql.join(';\n') + ';' : sql;
  return (
    <div role="status" className="space-y-2">
      <div className="pma-success">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />
        <div className="flex-1">{message}</div>
        {onDismiss && (
          <button type="button" onClick={onDismiss} className="text-xs text-muted-foreground hover:underline">
            Dismiss
          </button>
        )}
      </div>
      {text && <pre className="pma-sql">{text}</pre>}
    </div>
  );
}

export function ErrorMessage({ children, sql }: { children: React.ReactNode; sql?: string }) {
  return (
    <div role="alert" className="space-y-2">
      <div className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
        <div className="flex-1">
          <p className="font-medium text-destructive">Error</p>
          <div>{children}</div>
        </div>
      </div>
      {sql && <pre className="pma-sql">{sql}</pre>}
    </div>
  );
}

export function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="pma-notice">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-link" aria-hidden />
      <div className="flex-1">{children}</div>
    </div>
  );
}
