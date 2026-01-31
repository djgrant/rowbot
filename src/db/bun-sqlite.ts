import { Database } from "bun:sqlite";
import type { DatabaseAdapter, DbSnapshot, SqlExecutionResult } from "../types/index.ts";
import { splitSqlStatements } from "../utils/sql.ts";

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

  constructor(conversationId: string) {
    this.db = getOrCreateDb(conversationId);
  }

  getSnapshot(): DbSnapshot {
    const tables = this.db
      .query(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
      )
      .all() as { name: string }[];

    const snapshot: DbSnapshot = {};

    for (const { name } of tables) {
      const schema = this.db.query(`PRAGMA table_info('${name}')`).all();
      const rows = this.db.query(`SELECT * FROM '${name}' LIMIT 1000`).all();
      snapshot[name] = { schema, rows };
    }

    return snapshot;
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
    const tables = this.db
      .query(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
      )
      .all() as { name: string }[];

    for (const { name } of tables) {
      this.db.run(`DROP TABLE IF EXISTS '${name}'`);
    }

    return this.getSnapshot();
  }
}
