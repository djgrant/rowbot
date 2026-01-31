import type { DbSnapshot } from "../types/index.ts";

/**
 * Query executor interface - abstracts over Bun SQLite and Cloudflare SQL
 */
export interface QueryExecutor {
  query<T = any>(sql: string): T[];
  exec(sql: string): void;
}

/**
 * Build a database snapshot from table names and query executor
 */
export function buildSnapshot(
  tableNames: string[],
  executor: QueryExecutor
): DbSnapshot {
  const snapshot: DbSnapshot = {};

  for (const name of tableNames) {
    const schema = executor.query(`PRAGMA table_info('${name}')`);
    const rows = executor.query(`SELECT * FROM '${name}' LIMIT 1000`);
    snapshot[name] = { schema, rows };
  }

  return snapshot;
}

/**
 * Get list of user tables (excluding sqlite_ and _cf_ internal tables)
 */
export function getUserTableNames(executor: QueryExecutor): string[] {
  const tables = executor.query<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'"
  );
  return tables.map((t) => t.name);
}
