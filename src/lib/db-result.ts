/**
 * Normalise a raw `db.execute()` result.
 *
 * Drizzle's postgres-js driver resolves to an array of rows, while the PGlite
 * driver resolves to `{ rows }`. Production runs on postgres-js and the local
 * review build runs on PGlite, so every raw-SQL call site must accept both
 * shapes instead of assuming one of them.
 */
export function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  const rows = (result as { rows?: unknown } | null | undefined)?.rows;
  return Array.isArray(rows) ? (rows as T[]) : [];
}