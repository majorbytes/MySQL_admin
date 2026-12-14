import { Page } from '@/components/pma/panel';
import { StatusSubnav } from '@/components/server/status-subnav';
import { Monitor } from '@/components/server/monitor';
import { HelpTip } from '@/components/help/help-tip';

export default function MonitorPage() {
  return (
    <Page className="max-w-none">
      <StatusSubnav />
      <h2 className="flex items-center gap-1 text-lg font-semibold">
        Monitor
        <HelpTip label="Help: Monitor" href="/help/monitoring#monitor">
          Live charts from the server&apos;s status counters (SHOW GLOBAL STATUS), read every few seconds. Rates are the change
          between two readings. Hover a chart to see the values at a moment.
        </HelpTip>
      </h2>
      <Monitor />
    </Page>
  );
}
