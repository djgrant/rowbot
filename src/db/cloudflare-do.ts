import { DurableObject } from "cloudflare:workers";
import type { DatabaseAdapter, DbSnapshot, SqlExecutionResult } from "../types/index.ts";
import { splitSqlStatements } from "../utils/sql.ts";
import { buildSnapshot, getUserTableNames, type QueryExecutor } from "./utils.ts";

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
 * Durable Object for per-conversation SQLite storage on Cloudflare Workers
 */
export class SqlSessionV2 extends DurableObject implements DatabaseAdapter {
  private sql: SqlStorage;
  private executor: QueryExecutor;

  constructor(ctx: DurableObjectState, env: DurableObjectEnv) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.executor = {
      query: <T>(sql: string) => this.sql.exec(sql).toArray() as T[],
      exec: (sql: string) => this.sql.exec(sql),
    };
  }

  async getSnapshot(): Promise<DbSnapshot> {
    const tableNames = getUserTableNames(this.executor);
    return buildSnapshot(tableNames, this.executor);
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
    const tableNames = getUserTableNames(this.executor);
    for (const name of tableNames) {
      this.sql.exec(`DROP TABLE IF EXISTS '${name}'`);
    }
    return this.getSnapshot();
  }
}
