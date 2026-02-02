import type { DbSnapshot, SqlExecutionResult } from "../types/index.ts";
import { splitSqlStatements } from "../utils/sql.ts";

export interface QueryExecutor {
  query<T = any>(sql: string): T[];
  exec(sql: string): void;
  changes?(): number;
}

export function buildSnapshot(tableNames: string[], executor: QueryExecutor): DbSnapshot {
  return Object.fromEntries(
    tableNames.map((name) => {
      const fkList = executor.query<{ table: string; from: string; to: string }>(
        `PRAGMA foreign_key_list('${name}')`
      );
      return [
        name,
        {
          schema: executor.query(`PRAGMA table_info('${name}')`),
          rows: executor.query(`SELECT * FROM '${name}' LIMIT 1000`),
          foreignKeys: fkList.map(fk => ({ from: fk.from, table: fk.table, to: fk.to })),
        },
      ];
    })
  );
}

export function getUserTableNames(executor: QueryExecutor): string[] {
  const tables = executor.query<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'"
  );
  return tables.map((t) => t.name);
}

export function executeSqlStatements(
  sql: string,
  executor: QueryExecutor
): SqlExecutionResult {
  try {
    const statements = splitSqlStatements(sql);
    const results: any[] = [];

    for (const stmt of statements) {
      if (stmt.toLowerCase().startsWith("select")) {
        results.push(executor.query(stmt));
      } else {
        executor.exec(stmt);
        results.push({ affected: executor.changes?.() ?? true });
      }
    }

    return { success: true, results };
  } catch (e: any) {
    return { success: false, error: e.message };
  }
}
