import { Download } from 'lucide-react';
import { formatBytes } from '@/lib/explorer/format';
import { sniff } from '@/lib/blob/sniff';
import type { CellValue } from '@/lib/query/types';

const MAX_RENDER = 300;

/** `blobHref`: /api/blob URL for this cell (tables with a primary key), enabling preview / download. */
export function CellView({ value, blobHref }: { value: CellValue; blobHref?: string }) {
  if (value === null) return <span className="italic text-muted-foreground">NULL</span>;
  if (typeof value === 'number') return <span className="tabular-nums">{value}</span>;
  if (typeof value === 'string') {
    if (value === '') return <span className="text-muted-foreground/60" aria-label="empty string">&apos;&apos;</span>;
    return (
      <span title={value.length > 40 ? value.slice(0, 2_000) : undefined}>
        {value.length > MAX_RENDER ? `${value.slice(0, MAX_RENDER)}…` : value}
      </span>
    );
  }
  if ('$binary' in value) {
    const kind = sniff(value.hex);
    if (blobHref && value.length > 0) {
      const label = `${kind.ext === 'bin' ? 'BLOB' : kind.ext.toUpperCase()} ${formatBytes(value.length)}`;
      return (
        <span className="inline-flex items-center gap-2">
          {kind.image && (
            <a href={`${blobHref}&inline=1`} target="_blank" rel="noreferrer" title="Open the image" onClick={(e) => e.stopPropagation()}>
              {/* eslint-disable-next-line @next/next/no-img-element -- streamed from the database, not a static asset */}
              <img src={`${blobHref}&inline=1`} alt={label} loading="lazy" className="h-10 max-w-24 rounded border bg-[repeating-conic-gradient(#8882_0_25%,transparent_0_50%)] bg-[length:10px_10px] object-contain" />
            </a>
          )}
          <a
            href={blobHref}
            download
            className="inline-flex items-center gap-1 font-mono text-xs text-link hover:underline"
            title={`Download (${value.length.toLocaleString()} bytes)`}
            onClick={(e) => e.stopPropagation()}
          >
            <Download className="h-3 w-3" aria-hidden />[{label}]
          </a>
        </span>
      );
    }
    return (
      <span
        className="font-mono text-xs text-muted-foreground"
        title={`0x${value.hex}${value.length > 64 ? '…' : ''}`}
      >
        [BLOB {formatBytes(value.length)}]
      </span>
    );
  }
  return (
    <span title={`${value.length.toLocaleString()} characters (truncated)`}>
      {value.preview.slice(0, MAX_RENDER)}…{' '}
      <span className="text-xs text-muted-foreground">[{formatBytes(value.length)}]</span>
    </span>
  );
}
