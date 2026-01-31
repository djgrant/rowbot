import type { DatabaseAdapter, ChatRequest, ResetRequest, RestoreRequest, ChatMessage } from "../types/index.ts";
import { handleChatStream, getSseHeaders } from "../services/chat.ts";

/**
 * Handle chat endpoint
 */
export async function handleChat(
  db: DatabaseAdapter,
  body: ChatRequest
): Promise<Response> {
  const { messages, pinnedTables } = body;

  const stream = await handleChatStream(db, messages, pinnedTables);

  return new Response(stream, {
    headers: getSseHeaders(),
  });
}

/**
 * Handle reset endpoint
 */
export async function handleReset(
  db: DatabaseAdapter
): Promise<Response> {
  const tables = await db.reset();
  return Response.json({ success: true, tables });
}

/**
 * Handle restore endpoint - replay messages to rebuild state
 */
export async function handleRestore(
  db: DatabaseAdapter,
  body: RestoreRequest
): Promise<Response> {
  const { messages } = body;

  // Reset the database
  await db.reset();

  // Replay all assistant SQL messages to rebuild state
  for (const msg of messages) {
    if (msg.role === "assistant" && msg.content) {
      await db.executeSQL(msg.content);
    }
  }

  const tables = await db.getSnapshot();
  return Response.json({ success: true, tables });
}
