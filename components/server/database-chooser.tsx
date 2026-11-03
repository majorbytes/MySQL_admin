'use client';
import { useRouter } from 'next/navigation';

/** Server-level Import: pick the target database (the import runs inside it). */
export function DatabaseChooser({ databases, value }: { databases: string[]; value: string | null }) {
  const router = useRouter();
  return (
    <label className="flex items-center gap-2 text-sm">
      Import into database
      <select
        value={value ?? ''}
        onChange={(e) => router.push(e.target.value ? `/server/import?db=${encodeURIComponent(e.target.value)}` : '/server/import')}
        className="h-8 rounded-md border bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <option value="">Choose…</option>
        {databases.map((d) => (
          <option key={d} value={d}>{d}</option>
        ))}
      </select>
    </label>
  );
}
