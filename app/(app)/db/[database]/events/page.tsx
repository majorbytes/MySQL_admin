import { decodeParam } from '@/lib/params';
import { getEventScheduler, listEvents } from '@/lib/explorer/programs';
import { Page } from '@/components/pma/panel';
import { EventsPanel } from '@/components/programs/events';

export default async function EventsPage({ params }: PageProps<'/db/[database]/events'>) {
  const database = decodeParam((await params).database);
  const [events, scheduler] = await Promise.all([listEvents(database), getEventScheduler()]);
  return (
    <Page>
      <EventsPanel key={database} database={database} events={events} scheduler={scheduler} />
    </Page>
  );
}
