import type { ClairicClient } from "./clairic.ts";
import type { GptOssClient } from "./gpt-oss.ts";
import {
  buildConversationState,
  buildDataRequest,
  buildSchemaRequest,
  compileVisualizationSql,
  largestMarkdownTable,
  schemaFromAnswers,
} from "./visualize.ts";
import type {
  DatabaseAdapter,
  DbSnapshot,
  ChatMessage,
  StatusEvent,
  ResultEvent,
  ErrorEvent,
} from "../types/index.ts";

const ENCODER = new TextEncoder();

function encodeEvent(event: string, data: unknown): Uint8Array {
  return ENCODER.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

async function hashSnapshot(snapshot: DbSnapshot): Promise<string> {
  const sorted = Object.entries(snapshot)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, table]) => `${name}:${JSON.stringify(table)}`)
    .join("|");

  const hashBuffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sorted));
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 16);
}

function getUserMessages(messages: ChatMessage[]): { role: "user"; content: string }[] {
  const userMessages = messages.filter((m) => m.role === "user");
  if (userMessages.length === 0) {
    const last = messages.at(-1);
    if (last) return [{ role: "user", content: last.content }];
    return [];
  }
  return userMessages.map((m) => ({ role: "user", content: m.content }));
}

export async function handleChatStream(
  db: DatabaseAdapter,
  messages: ChatMessage[],
  models: { clairic: ClairicClient; gpt: GptOssClient },
  pinnedTables?: string[],
): Promise<ReadableStream> {
  const snapshot = await db.getSnapshot();
  const userMessages = getUserMessages(messages);

  return new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => controller.enqueue(encodeEvent(event, data));

      try {
        const state = buildConversationState(userMessages);
        if (!state) {
          send("error", { error: "No message to read." } as ErrorEvent);
          return;
        }

        send("status", { status: "generating" } as StatusEvent);

        const referenceDate = new Date().toISOString().slice(0, 10);
        const factsheet = await models.gpt.writeFactsheet(state);
        const source = largestMarkdownTable(factsheet) ?? factsheet;
        const schemaResult = await models.clairic.run(buildSchemaRequest(source, referenceDate));
        const schema = schemaFromAnswers(source, schemaResult.answers);
        if (schema.columns.length === 0) {
          send("error", {
            error: "Clairic did not find a schema in the factsheet.",
          } as ErrorEvent);
          return;
        }

        const dataResult = await models.clairic.run(buildDataRequest(source, schema, referenceDate));
        const sql = compileVisualizationSql({
          state: source,
          schema,
          answers: dataResult.answers,
          snapshot,
          pinnedTables,
        });

        if (!sql) {
          send("error", {
            error: "Clairic did not return rows for that schema.",
          } as ErrorEvent);
          return;
        }

        const result = await db.executeSQL(sql);
        const newSnapshot = await db.getSnapshot();
        const snapshotId = crypto.randomUUID();

        send("result", {
          snapshotId,
          snapshotHash: await hashSnapshot(newSnapshot),
          tableNames: Object.keys(newSnapshot),
          sql,
          execution: result,
          tables: newSnapshot,
        } as ResultEvent);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Workers AI request failed";
        send("error", { error: message } as ErrorEvent);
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
