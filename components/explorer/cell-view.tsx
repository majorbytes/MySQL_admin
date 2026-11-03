import { formatBytes } from '@/lib/explorer/format';
import type { CellValue } from '@/lib/query/types';

const MAX_RENDER = 300;

export function CellView({ value }: { value: CellValue }) {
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
