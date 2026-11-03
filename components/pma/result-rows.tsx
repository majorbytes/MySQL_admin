/** Small result grid for maintenance statements (CHECK / OPTIMIZE / … return rows). */
export function ResultRows({ rows }: { rows: Record<string, string>[] }) {
  const cols = Object.keys(rows[0] ?? {});
  return (
    <div className="overflow-x-auto">
      <table className="pma-table min-w-0">
        <thead>
          <tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>{cols.map((c) => <td key={c} className="font-mono text-xs">{r[c]}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
