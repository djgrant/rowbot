import type { DbSnapshot, SqlExecutionResult } from "../types/index.ts";
import { splitSqlStatements } from "../utils/sql.ts";

export interface QueryExecutor {
  query<T = any>(sql: string): T[];
  exec(sql: string): void;
  changes?(): number;
}

/**
 * Foreign keys are recorded here instead of being declared on the tables.
 * Durable Objects always enforce declared foreign keys, and enforcement only
 * breaks turns (drop order, replacing a parent table, dangling references)
 * when the relationships exist purely so the UI can draw them.
 */
const FK_TABLE = "_rowbot_foreign_keys";
const PROBE_TABLE = "_rowbot_probe";

type ForeignKeyRow = { table: string; from: string; to: string | null };

function ensureFkTable(executor: QueryExecutor): void {
  executor.exec(
    `CREATE TABLE IF NOT EXISTS ${FK_TABLE} (tbl TEXT NOT NULL, from_col TEXT NOT NULL, ref_table TEXT NOT NULL, to_col TEXT)`,
  );
}

function quote(value: string | null): string {
  return value === null ? "NULL" : `'${value.replace(/'/g, "''")}'`;
}

const IDENT = String.raw`(?:"[^"]+"|\x60[^\x60]+\x60|\[[^\]]+\]|\w+)`;
const FK_ACTIONS = String.raw`(?:\s+(?:ON\s+(?:DELETE|UPDATE)\s+(?:SET\s+NULL|SET\s+DEFAULT|CASCADE|RESTRICT|NO\s+ACTION)|MATCH\s+\w+|NOT\s+DEFERRABLE|DEFERRABLE)(?:\s+INITIALLY\s+(?:DEFERRED|IMMEDIATE))?)*`;
const REFERENCES = String.raw`REFERENCES\s+${IDENT}\s*(?:\([^)]*\))?${FK_ACTIONS}`;
const TABLE_FK = new RegExp(String.raw`,\s*(?:CONSTRAINT\s+${IDENT}\s+)?FOREIGN\s+KEY\s*\([^)]*\)\s*${REFERENCES}`, "gi");
const COLUMN_FK = new RegExp(String.raw`(?:CONSTRAINT\s+${IDENT}\s+)?${REFERENCES}`, "gi");
const CREATE_TABLE = new RegExp(String.raw`^create\s+table\s+(if\s+not\s+exists\s+)?(${IDENT})`, "i");
const DROP_TABLE = new RegExp(String.raw`^drop\s+table\s+(?:if\s+exists\s+)?(${IDENT})`, "i");

function unquote(ident: string): string {
  return /^["`\[]/.test(ident) ? ident.slice(1, -1) : ident;
}

function tableExists(name: string, executor: QueryExecutor): boolean {
  return executor.query(`SELECT 1 FROM sqlite_master WHERE type='table' AND name = ${quote(name)}`).length > 0;
}

/**
 * Creates the table without its foreign key clauses and records them in FK_TABLE.
 * Returns false when the statement should run unchanged instead.
 */
function createTableWithoutForeignKeys(stmt: string, executor: QueryExecutor): boolean {
  const match = stmt.match(CREATE_TABLE);
  if (!match || !/\breferences\b/i.test(stmt)) return false;
  const name = unquote(match[2]!);
  if (tableExists(name, executor)) return false; // let SQLite report or no-op as usual

  // SQLite parses the original definition; read the keys back from a probe table.
  let foreignKeys: ForeignKeyRow[];
  let columns: string;
  try {
    executor.exec(`DROP TABLE IF EXISTS ${PROBE_TABLE}`);
    executor.exec(`CREATE TABLE ${PROBE_TABLE}${stmt.slice(match[0].length)}`);
    foreignKeys = executor.query<ForeignKeyRow>(`PRAGMA foreign_key_list('${PROBE_TABLE}')`);
    columns = JSON.stringify(executor.query(`PRAGMA table_info('${PROBE_TABLE}')`));
    executor.exec(`DROP TABLE ${PROBE_TABLE}`);
  } catch {
    return false;
  }

  try {
    executor.exec(stmt.replace(TABLE_FK, "").replace(COLUMN_FK, ""));
  } catch {
    return false;
  }
  // Stripping is textual; if it touched anything besides the keys, keep the original.
  const strippedColumns = JSON.stringify(executor.query(`PRAGMA table_info(${quote(name)})`));
  const stillDeclared = executor.query(`PRAGMA foreign_key_list(${quote(name)})`).length > 0;
  if (strippedColumns !== columns || stillDeclared) {
    executor.exec(`DROP TABLE ${quote(name)}`);
    return false;
  }

  ensureFkTable(executor);
  executor.exec(`DELETE FROM ${FK_TABLE} WHERE tbl = ${quote(name)}`);
  for (const fk of foreignKeys) {
    executor.exec(
      `INSERT INTO ${FK_TABLE} VALUES (${quote(name)}, ${quote(fk.from)}, ${quote(fk.table)}, ${quote(fk.to)})`,
    );
  }
  return true;
}

/** Forgets every recorded foreign key; call when all user tables are dropped. */
export function clearForeignKeys(executor: QueryExecutor): void {
  executor.exec(`DROP TABLE IF EXISTS ${FK_TABLE}`);
}

function recordedForeignKeys(executor: QueryExecutor): Map<string, ForeignKeyRow[]> {
  const byTable = new Map<string, ForeignKeyRow[]>();
  if (!tableExists(FK_TABLE, executor)) return byTable;
  const rows = executor.query<{ tbl: string; from_col: string; ref_table: string; to_col: string | null }>(
    `SELECT tbl, from_col, ref_table, to_col FROM ${FK_TABLE}`,
  );
  for (const row of rows) {
    const list = byTable.get(row.tbl) ?? [];
    list.push({ table: row.ref_table, from: row.from_col, to: row.to_col });
    byTable.set(row.tbl, list);
  }
  return byTable;
}

export function buildSnapshot(tableNames: string[], executor: QueryExecutor): DbSnapshot {
  const recorded = recordedForeignKeys(executor);
  return Object.fromEntries(
    tableNames.map((name) => {
      // Tables created before keys were recorded still declare them.
      const fkList = [
        ...executor.query<ForeignKeyRow>(`PRAGMA foreign_key_list('${name}')`),
        ...(recorded.get(name) ?? []),
      ];
      return [
        name,
        {
          schema: executor.query(`PRAGMA table_info('${name}')`),
          rows: executor.query(`SELECT * FROM '${name}' LIMIT 1000`),
          foreignKeys: fkList.map((fk) => ({ from: fk.from, table: fk.table, to: fk.to as string })),
        },
      ];
    })
  );
}

export function getUserTableNames(executor: QueryExecutor): string[] {
  const tables = executor.query<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE '\\_rowbot\\_%' ESCAPE '\\'"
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
      } else if (createTableWithoutForeignKeys(stmt, executor)) {
        results.push({ affected: true });
      } else {
        executor.exec(stmt);
        const dropped = stmt.match(DROP_TABLE);
        if (dropped && tableExists(FK_TABLE, executor)) {
          executor.exec(`DELETE FROM ${FK_TABLE} WHERE tbl = ${quote(unquote(dropped[1]!))}`);
        }
        results.push({ affected: executor.changes?.() ?? true });
      }
    }

    return { success: true, results };
  } catch (e: any) {
    return { success: false, error: e.message };
  }
}
