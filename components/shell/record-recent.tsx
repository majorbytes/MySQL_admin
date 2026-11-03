'use client';
import { useEffect } from 'react';
import { pushRecent } from '@/lib/recent';

/** Adds the table being viewed to the navigation panel's Recent list. */
export function RecordRecent({ database, table }: { database: string; table: string }) {
  useEffect(() => pushRecent({ database, table }), [database, table]);
  return null;
}
