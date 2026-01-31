import { Database } from "bun:sqlite";
import type { DatabaseAdapter, DbSnapshot, SqlExecutionResult } from "../types/index.ts";
import { splitSqlStatements } from "../utils/sql.ts";
import { buildSnapshot, getUserTableNames, type QueryExecutor } from "./utils.ts";

/**
 * In-memory database storage - maps conversation IDs to SQLite databases
 */
const databases = new Map<string, Database>();

/**
 * Get or create a database for a conversation
 */
export function getOrCreateDb(conversationId: string): Database {
  let db = databases.get(conversationId);
  if (!db) {
    db = new Database(":memory:");
    databases.set(conversationId, db);
  }
  return db;
}

/**
 * Delete a database for a conversation
 */
export function deleteDb(conversationId: string): void {
  databases.delete(conversationId);
}

/**
 * Bun SQLite database adapter
 */
export class BunSqliteAdapter implements DatabaseAdapter {
  private db: Database;
  private executor: QueryExecutor;

  constructor(conversationId: string) {
    this.db = getOrCreateDb(conversationId);
    this.executor = {
      query: <T>(sql: string) => this.db.query(sql).all() as T[],
      exec: (sql: string) => this.db.run(sql),
    };
  }

  getSnapshot(): DbSnapshot {
    const tableNames = getUserTableNames(this.executor);
    return buildSnapshot(tableNames, this.executor);
  }

  executeSQL(sql: string): SqlExecutionResult {
    try {
      const statements = splitSqlStatements(sql);
      const results: any[] = [];

      for (const stmt of statements) {
        if (stmt.toLowerCase().startsWith("select")) {
          results.push(this.db.query(stmt).all());
        } else {
          this.db.run(stmt);
          results.push({ affected: this.db.query("SELECT changes() as count").get() });
        }
      }

      return { success: true, results };
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  }

  reset(): DbSnapshot {
    const tableNames = getUserTableNames(this.executor);
    for (const name of tableNames) {
      this.db.run(`DROP TABLE IF EXISTS '${name}'`);
    }
    return this.getSnapshot();
  }
}
