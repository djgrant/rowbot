import { DurableObject } from "cloudflare:workers";
import type { DurableObjectState, SqlStorage } from "@cloudflare/workers-types";
import type { SpendLedger } from "../services/spend.ts";

/** A single global instance holds the running total for each UTC day. */
export class SpendLedgerDO extends DurableObject implements SpendLedger {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Record<string, unknown>) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS daily_spend (day TEXT PRIMARY KEY, usd REAL NOT NULL)");
  }

  private spent(day: string): number {
    const row = this.sql.exec<{ usd: number }>("SELECT usd FROM daily_spend WHERE day = ?", day).toArray()[0];
    return row?.usd ?? 0;
  }

  private write(day: string, usd: number): void {
    this.sql.exec(
      "INSERT INTO daily_spend (day, usd) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET usd = excluded.usd",
      day,
      usd,
    );
  }

  async reserve(day: string, usd: number, capUsd: number) {
    const spentUsd = this.spent(day);
    if (spentUsd + usd > capUsd) return { ok: false, spentUsd };
    this.write(day, spentUsd + usd);
    return { ok: true, spentUsd: spentUsd + usd };
  }

  async settle(day: string, reservedUsd: number, actualUsd: number) {
    this.write(day, Math.max(0, this.spent(day) - reservedUsd + actualUsd));
  }
}
