'use server';
import { z } from 'zod';
import type { ActionResult } from '@/lib/db/types';
import { getSession } from '@/lib/auth/session';
import { updateStore } from '@/lib/store/app-store';

const LayoutSchema = z.record(
  z.string().min(1).max(64),
  z.object({ x: z.number().finite().min(-100_000).max(100_000), y: z.number().finite().min(-100_000).max(100_000) }),
);

/** Saves table positions for a database (shared by everyone who uses this server). Empty = reset. */
export async function saveDesignerLayoutAction(input: { database: string; layout: Record<string, { x: number; y: number }> }): Promise<ActionResult<null>> {
  const cfg = await getSession();
  if (!cfg) return { ok: false, error: 'Session expired', code: 'UNAUTHENTICATED' };
  const database = z.string().min(1).max(64).safeParse(input.database);
  const layout = LayoutSchema.safeParse(input.layout);
  if (!database.success || !layout.success || Object.keys(layout.data).length > 5000) return { ok: false, error: 'Invalid layout' };
  try {
    await updateStore(cfg, (s) => {
      if (Object.keys(layout.data).length) s.designer[database.data] = layout.data;
      else delete s.designer[database.data];
    });
    return { ok: true, data: null };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
