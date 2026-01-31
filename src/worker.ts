import { Hono } from "hono";
import { SqlSession, SqlSessionV2, type DurableObjectEnv } from "./db/cloudflare-do.ts";
import { handleChat, handleReset, handleRestore } from "./routes/handlers.ts";
import type { ChatRequest, ResetRequest, RestoreRequest } from "./types/index.ts";

// Re-export Durable Objects for Cloudflare Workers
export { SqlSession, SqlSessionV2 };

interface Env extends DurableObjectEnv {}

const app = new Hono<{ Bindings: Env }>();

/**
 * Verify Turnstile token for bot protection
 */
async function verifyTurnstile(token: string, secretKey: string): Promise<boolean> {
  const formData = new FormData();
  formData.append("secret", secretKey);
  formData.append("response", token);

  const result = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: formData,
  });

  const outcome = await result.json<{ success: boolean }>();
  return outcome.success;
}

/**
 * Get Durable Object stub for a conversation
 */
function getSession(env: Env, conversationId: string): SqlSessionV2 {
  const id = env.SQL_SESSION.idFromName(conversationId);
  return env.SQL_SESSION.get(id);
}

// Chat endpoint with SSE streaming
app.post("/api/chat", async (c) => {
  const { conversationId, pinnedTables, turnstileToken, messages } = await c.req.json<ChatRequest & { turnstileToken?: string }>();

  // Validate Turnstile token if provided
  if (turnstileToken) {
    const isValid = await verifyTurnstile(turnstileToken, c.env.TURNSTILE_SECRET_KEY);
    if (!isValid) {
      return c.json({ error: "Turnstile verification failed" }, 403);
    }
  }

  const session = getSession(c.env, conversationId);
  return handleChat(session, { conversationId, pinnedTables, messages });
});

// Reset endpoint - clear all tables
app.post("/api/reset", async (c) => {
  const { conversationId } = await c.req.json<ResetRequest>();
  const session = getSession(c.env, conversationId);
  return handleReset(session);
});

// Restore endpoint - replay messages to rebuild state
app.post("/api/restore", async (c) => {
  const { conversationId, snapshotId, messages } = await c.req.json<RestoreRequest>();
  const session = getSession(c.env, conversationId);
  return handleRestore(session, { conversationId, snapshotId, messages });
});

export default app;
