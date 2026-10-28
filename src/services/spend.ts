import {
  MAX_COMPLETION_TOKENS,
  USD_PER_INPUT_TOKEN,
  USD_PER_OUTPUT_TOKEN,
  type CompletionInput,
  type TokenUsage,
} from "./deepseek.ts";

export const DEFAULT_DAILY_CAP_USD = 0.3;

/**
 * Daily spend ledger. Each model call reserves its worst-case cost up front
 * and settles to the actual cost afterwards, so concurrent requests can never
 * push the day's total over the cap.
 */
export interface SpendLedger {
  reserve(day: string, usd: number, capUsd: number): Promise<{ ok: boolean; spentUsd: number }>;
  settle(day: string, reservedUsd: number, actualUsd: number): Promise<void>;
}

export class SpendCapError extends Error {
  constructor(capUsd: number) {
    super(`Daily AI budget of $${capUsd.toFixed(2)} reached. Try again after midnight UTC.`);
  }
}

export function utcDay(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

// Tokens average ~4 characters; dividing by 2.5 deliberately over-estimates.
function estimateTokens(text: string): number {
  return Math.ceil(text.length / 2.5);
}

export function worstCaseCostUsd(input: CompletionInput): number {
  const chars = input.system + input.messages.map((m) => m.content).join("");
  return estimateTokens(chars) * USD_PER_INPUT_TOKEN + MAX_COMPLETION_TOKENS * USD_PER_OUTPUT_TOKEN;
}

export function actualCostUsd(input: CompletionInput, output: string, usage: TokenUsage | null): number {
  if (usage) {
    return usage.inputTokens * USD_PER_INPUT_TOKEN + usage.outputTokens * USD_PER_OUTPUT_TOKEN;
  }
  const chars = input.system + input.messages.map((m) => m.content).join("");
  return estimateTokens(chars) * USD_PER_INPUT_TOKEN + estimateTokens(output) * USD_PER_OUTPUT_TOKEN;
}

export function parseCapUsd(value: string | undefined): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 && value?.trim() ? parsed : DEFAULT_DAILY_CAP_USD;
}

/** Ledger state for one process. The local server uses this; the Worker uses a Durable Object. */
export class InMemorySpendLedger implements SpendLedger {
  private committed = new Map<string, number>();

  async reserve(day: string, usd: number, capUsd: number) {
    const spentUsd = this.committed.get(day) ?? 0;
    if (spentUsd + usd > capUsd) return { ok: false, spentUsd };
    this.committed.set(day, spentUsd + usd);
    return { ok: true, spentUsd: spentUsd + usd };
  }

  async settle(day: string, reservedUsd: number, actualUsd: number) {
    const spentUsd = this.committed.get(day) ?? 0;
    this.committed.set(day, Math.max(0, spentUsd - reservedUsd + actualUsd));
  }
}
