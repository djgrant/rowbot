import { gateway } from "@ai-sdk/gateway";
import { generateText } from "ai";
import { buildSystemPrompt } from "../config/prompts.ts";
import type {
  DatabaseAdapter,
  DbSnapshot,
  ChatMessage,
  SqlExecutionResult,
  RetryDebugInfo,
  StatusEvent,
  RetryEvent,
  ResultEvent,
  ErrorEvent,
} from "../types/index.ts";

const MAX_RETRIES = 5;

/**
 * Generate a hash for a database snapshot using SHA-256
 */
export async function hashSnapshot(snapshot: DbSnapshot): Promise<string> {
  const sorted = Object.keys(snapshot)
    .sort()
    .map((name) => {
      const table = snapshot[name]!;
      return `${name}:${JSON.stringify({
        schema: table.schema,
        rows: table.rows,
      })}`;
    })
    .join("|");

  const encoder = new TextEncoder();
  const data = encoder.encode(sorted);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
}

/**
 * Format table info for system prompt
 */
export function formatTableInfo(snapshot: DbSnapshot): string {
  return Object.entries(snapshot)
    .map(([name, { schema }]) => {
      const cols = (schema as any[])
        .map((c) => `${c.name} ${c.type}`)
        .join(", ");
      return `- ${name}(${cols})`;
    })
    .join("\n");
}

/**
 * Format pinned tables info for system prompt
 */
export function formatPinnedInfo(pinnedTables: string[] | undefined): string {
  return pinnedTables?.length
    ? pinnedTables.map((t) => `- ${t}`).join("\n")
    : "(none)";
}

/**
 * Create SSE event encoder
 */
function createSseEncoder() {
  const encoder = new TextEncoder();
  return (event: string, data: any): Uint8Array => {
    return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
}

/**
 * Handle a chat request and return a streaming response
 */
export async function handleChatStream(
  db: DatabaseAdapter,
  messages: ChatMessage[],
  pinnedTables?: string[]
): Promise<ReadableStream> {
  // Get current table schemas for context
  const snapshot = await db.getSnapshot();
  const tableInfo = formatTableInfo(snapshot);
  const pinnedInfo = formatPinnedInfo(pinnedTables);
  const systemPrompt = buildSystemPrompt(tableInfo, pinnedInfo);

  const model = gateway.languageModel("openai/gpt-oss-120b");

  const userHistory = messages.filter((m) => m.role === "user");
  const assistantPayload =
    userHistory.length > 0
      ? userHistory.map((m) => ({ role: "user" as const, content: m.content }))
      : [{ role: "user" as const, content: messages.at(-1)?.content ?? "" }];

  const assistantCall = (payload: { role: "user"; content: string }[]) =>
    generateText({
      model,
      system: systemPrompt,
      messages: payload,
    });

  const encodeSse = createSseEncoder();

  return new ReadableStream({
    async start(controller) {
      const sendEvent = (event: string, data: any) => {
        controller.enqueue(encodeSse(event, data));
      };

      try {
        sendEvent("status", { status: "generating" } as StatusEvent);

        const { text: sql } = await assistantCall(assistantPayload);

        let execResult = await db.executeSQL(sql);
        let finalSql = sql;
        let attempt = 0;
        let debugInfo: RetryDebugInfo | undefined;

        while (!execResult.success && attempt < MAX_RETRIES) {
          attempt++;

          if (attempt === 1) {
            debugInfo = {
              attemptedFix: true,
              originalSql: sql,
              originalError: execResult.error,
              attempts: 0,
            };
          }

          sendEvent("retry", {
            attempt,
            maxRetries: MAX_RETRIES,
            error: execResult.error,
          } as RetryEvent);

          const debugPrompt = `sql + error: ${finalSql} → ${execResult.error ?? "unknown error"}; please fix only the failing statement and return the corrected SQL.`;
          const { text: fixedSql } = await assistantCall([
            { role: "user", content: debugPrompt },
          ]);

          finalSql = fixedSql;
          execResult = await db.executeSQL(fixedSql);

          if (debugInfo) {
            debugInfo.attempts = attempt;
          }
        }

        const newSnapshot = await db.getSnapshot();
        const snapshotId = crypto.randomUUID();
        const snapshotHash = await hashSnapshot(newSnapshot);
        const tableNames = Object.keys(newSnapshot);

        sendEvent("result", {
          snapshotId,
          snapshotHash,
          tableNames,
          sql: finalSql,
          execution: debugInfo
            ? { ...execResult, debug: debugInfo }
            : execResult,
          tables: newSnapshot,
        } as ResultEvent);
      } catch (err: any) {
        sendEvent("error", { error: err.message } as ErrorEvent);
      } finally {
        controller.close();
      }
    },
  });
}

/**
 * Get SSE response headers
 */
export function getSseHeaders(): Record<string, string> {
  return {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  };
}
