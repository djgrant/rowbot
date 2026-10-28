import { Database } from "bun:sqlite";
import type { DatabaseAdapter, DbSnapshot, SqlExecutionResult } from "../types/index.ts";
import { buildSnapshot, clearForeignKeys, getUserTableNames, executeSqlStatements, type QueryExecutor } from "./utils.ts";

const databases = new Map<string, Database>();

export function getOrCreateDb(conversationId: string): Database {
  let db = databases.get(conversationId);
  if (!db) {
    db = new Database(":memory:");
    db.run("PRAGMA foreign_keys = ON");
    databases.set(conversationId, db);
  }
  return db;
}

export function deleteDb(conversationId: string): void {
  databases.delete(conversationId);
}

export class BunSqliteAdapter implements DatabaseAdapter {
  private db: Database;
  private executor: QueryExecutor;

  constructor(conversationId: string) {
    this.db = getOrCreateDb(conversationId);
    this.executor = {
      query: <T>(sql: string) => this.db.query(sql).all() as T[],
      exec: (sql: string) => this.db.run(sql),
      changes: () => this.db.query("SELECT changes() as count").get() as number,
    };
  }

  async getSnapshot(): Promise<DbSnapshot> {
    const tableNames = getUserTableNames(this.executor);
    return buildSnapshot(tableNames, this.executor);
  }

  async executeSQL(sql: string): Promise<SqlExecutionResult> {
    return executeSqlStatements(sql, this.executor);
  }

  async reset(): Promise<DbSnapshot> {
    const tableNames = getUserTableNames(this.executor);
    for (const name of tableNames) {
      this.db.run(`DROP TABLE IF EXISTS '${name}'`);
    }
    clearForeignKeys(this.executor);
    return this.getSnapshot();
  }
}
