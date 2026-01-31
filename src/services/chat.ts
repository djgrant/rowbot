import { gateway } from "@ai-sdk/gateway";
import { generateText } from "ai";
import { buildSystemPrompt } from "../config/prompts.ts";
import type {
  DatabaseAdapter,
  DbSnapshot,
  ChatMessage,
  RetryDebugInfo,
  StatusEvent,
  RetryEvent,
  ResultEvent,
  ErrorEvent,
} from "../types/index.ts";

const MAX_RETRIES = 5;
const MODEL = gateway.languageModel("openai/gpt-oss-120b");
const ENCODER = new TextEncoder();

function encodeEvent(event: string, data: unknown): Uint8Array {
  return ENCODER.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

async function hashSnapshot(snapshot: DbSnapshot): Promise<string> {
  const sorted = Object.entries(snapshot)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, table]) => `${name}:${JSON.stringify(table)}`)
    .join("|");

  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sorted));
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 16);
}

export function formatTableInfo(snapshot: DbSnapshot): string {
  return Object.entries(snapshot)
    .map(([name, { schema }]) => {
      const cols = schema.map((c: { name: string; type: string }) => `${c.name} ${c.type}`).join(", ");
      return `- ${name}(${cols})`;
    })
    .join("\n");
}

export function formatPinnedInfo(pinnedTables?: string[]): string {
  if (!pinnedTables?.length) return "(none)";
  return pinnedTables.map((t) => `- ${t}`).join("\n");
}

function getUserMessages(messages: ChatMessage[]): { role: "user"; content: string }[] {
  const userMessages = messages.filter((m) => m.role === "user");
  if (userMessages.length > 0) {
    return userMessages.map((m) => ({ role: "user" as const, content: m.content }));
  }
  const lastMessage = messages.at(-1)?.content ?? "";
  return [{ role: "user" as const, content: lastMessage }];
}

export async function handleChatStream(
  db: DatabaseAdapter,
  messages: ChatMessage[],
  pinnedTables?: string[]
): Promise<ReadableStream> {
  const snapshot = await db.getSnapshot();
  const systemPrompt = buildSystemPrompt(formatTableInfo(snapshot), formatPinnedInfo(pinnedTables));
  const userMessages = getUserMessages(messages);

  return new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => controller.enqueue(encodeEvent(event, data));

      try {
        send("status", { status: "generating" } as StatusEvent);

        const { text: sql } = await generateText({
          model: MODEL,
          system: systemPrompt,
          messages: userMessages,
        });

        let result = await db.executeSQL(sql);
        let finalSql = sql;
        let attempt = 0;
        let debugInfo: RetryDebugInfo | undefined;

        while (!result.success && attempt < MAX_RETRIES) {
          attempt++;

          if (attempt === 1) {
            debugInfo = {
              attemptedFix: true,
              originalSql: sql,
              originalError: result.error,
              attempts: 0,
            };
          }

          send("retry", { attempt, maxRetries: MAX_RETRIES, error: result.error } as RetryEvent);

          const fixPrompt = `SQL failed: ${finalSql}\nError: ${result.error}\nReturn only the fixed SQL statement.`;
          const { text: fixedSql } = await generateText({
            model: MODEL,
            system: systemPrompt,
            messages: [{ role: "user", content: fixPrompt }],
          });

          finalSql = fixedSql;
          result = await db.executeSQL(fixedSql);

          if (debugInfo) debugInfo.attempts = attempt;
        }

        const newSnapshot = await db.getSnapshot();
        const snapshotId = crypto.randomUUID();

        send("result", {
          snapshotId,
          snapshotHash: await hashSnapshot(newSnapshot),
          tableNames: Object.keys(newSnapshot),
          sql: finalSql,
          execution: debugInfo ? { ...result, debug: debugInfo } : result,
          tables: newSnapshot,
        } as ResultEvent);
      } catch (err: any) {
        send("error", { error: err.message } as ErrorEvent);
      } finally {
        controller.close();
      }
    },
  });
}

export function getSseHeaders(): Record<string, string> {
  return {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  };
}
