import type { DatabaseAdapter, ChatRequest, ResetRequest, RestoreRequest } from "../types/index.ts";
import type { DeepseekClient } from "../services/deepseek.ts";
import { handleChatStream, getSseHeaders } from "../services/chat.ts";

export async function handleChat(
  db: DatabaseAdapter,
  body: ChatRequest,
  model: DeepseekClient,
): Promise<Response> {
  const { messages, pinnedTables } = body;
  const stream = await handleChatStream(db, messages, model, pinnedTables);
  return new Response(stream, { headers: getSseHeaders() });
}

export async function handleReset(
  db: DatabaseAdapter
): Promise<Response> {
  const tables = await db.reset();
  return Response.json({ success: true, tables });
}

export async function handleRestore(
  db: DatabaseAdapter,
  body: RestoreRequest
): Promise<Response> {
  const { messages } = body;
  await db.reset();

  for (const msg of messages) {
    if (msg.role === "assistant" && msg.content) {
      await db.executeSQL(msg.content);
    }
  }

  const tables = await db.getSnapshot();
  return Response.json({ success: true, tables });
}
