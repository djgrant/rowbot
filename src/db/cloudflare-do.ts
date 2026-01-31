import { DurableObject } from "cloudflare:workers";
import type { DatabaseAdapter, DbSnapshot, SqlExecutionResult } from "../types/index.ts";
import { splitSqlStatements } from "../utils/sql.ts";

// Cloudflare Workers types (provided by @cloudflare/workers-types)
import type { DurableObjectNamespace, SqlStorage, DurableObjectState } from "@cloudflare/workers-types";

/**
 * Durable Object environment interface
 */
export interface DurableObjectEnv {
  SQL_SESSION: DurableObjectNamespace<SqlSessionV2>;
  TURNSTILE_SECRET_KEY: string;
  AI_GATEWAY_API_KEY: string;
}

/**
 * Legacy class - kept for migration compatibility
 */
export class SqlSession extends DurableObject {}

/**
 * Durable Object for per-conversation SQLite storage on Cloudflare Workers
 */
export class SqlSessionV2 extends DurableObject implements DatabaseAdapter {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: DurableObjectEnv) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
  }

  async getSnapshot(): Promise<DbSnapshot> {
    const tables = this.sql
      .exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'")
      .toArray() as { name: string }[];

    const snapshot: DbSnapshot = {};

    for (const { name } of tables) {
      const schema = this.sql.exec(`PRAGMA table_info('${name}')`).toArray();
      const rows = this.sql.exec(`SELECT * FROM '${name}' LIMIT 1000`).toArray();
      snapshot[name] = { schema, rows };
    }

    return snapshot;
  }

  async executeSQL(sql: string): Promise<SqlExecutionResult> {
    try {
      const statements = splitSqlStatements(sql);
      const results: any[] = [];

      for (const stmt of statements) {
        if (stmt.toLowerCase().startsWith("select")) {
          results.push(this.sql.exec(stmt).toArray());
        } else {
          this.sql.exec(stmt);
          results.push({ affected: true });
        }
      }

      return { success: true, results };
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  }

  async reset(): Promise<DbSnapshot> {
    const tables = this.sql
      .exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'")
      .toArray() as { name: string }[];

    for (const { name } of tables) {
      this.sql.exec(`DROP TABLE IF EXISTS '${name}'`);
    }

    return this.getSnapshot();
  }
}
