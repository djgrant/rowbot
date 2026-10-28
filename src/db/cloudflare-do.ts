import { DurableObject } from "cloudflare:workers";
import type { DatabaseAdapter, DbSnapshot, SqlExecutionResult } from "../types/index.ts";
import { buildSnapshot, clearForeignKeys, getUserTableNames, executeSqlStatements, type QueryExecutor } from "./utils.ts";
import type { DurableObjectNamespace, SqlStorage, DurableObjectState } from "@cloudflare/workers-types";

export interface DurableObjectEnv {
  SQL_SESSION: DurableObjectNamespace<SqlSessionV2>;
  TURNSTILE_SECRET_KEY: string;
}

export class SqlSessionV2 extends DurableObject implements DatabaseAdapter {
  private sql: SqlStorage;
  private executor: QueryExecutor;

  constructor(ctx: DurableObjectState, env: DurableObjectEnv) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("PRAGMA foreign_keys = ON");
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
    return executeSqlStatements(sql, this.executor);
  }

  async reset(): Promise<DbSnapshot> {
    const tableNames = getUserTableNames(this.executor);
    for (const name of tableNames) {
      this.sql.exec(`DROP TABLE IF EXISTS '${name}'`);
    }
    clearForeignKeys(this.executor);
    return this.getSnapshot();
  }
}
