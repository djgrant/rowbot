import { Hono } from "hono";
import { SqlSessionV2 } from "./db/cloudflare-do.ts";
import { SpendLedgerDO } from "./db/spend-ledger-do.ts";
import { parseCapUsd } from "./services/spend.ts";
import type { DurableObjectEnv } from "./db/cloudflare-do.ts";
import { deepseekFromBinding } from "./services/deepseek.ts";
import { gptOssFromGateway } from "./services/gpt-oss.ts";
import { handleChat, handleReset, handleRestore } from "./routes/handlers.ts";
import type { ChatRequest, ResetRequest, RestoreRequest, DatabaseAdapter } from "./types/index.ts";

export { SqlSessionV2, SpendLedgerDO };

interface Env extends DurableObjectEnv {
  TURNSTILE_DISABLED?: string;
  AI: Ai;
  SPEND_LEDGER: DurableObjectNamespace<SpendLedgerDO>;
  DAILY_SPEND_CAP_USD?: string;
  AI_GATEWAY_API_KEY?: string;
  MODEL?: string;
}

const app = new Hono<{ Bindings: Env }>();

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

function getSession(env: Env, conversationId: string): DatabaseAdapter {
  const id = env.SQL_SESSION.idFromName(conversationId);
  return env.SQL_SESSION.get(id) as unknown as DatabaseAdapter;
}

app.post("/api/chat", async (c) => {
  const { conversationId, pinnedTables, turnstileToken, messages } =
    await c.req.json<ChatRequest & { turnstileToken?: string }>();

  const turnstileDisabled =
    c.env.TURNSTILE_DISABLED === "true" || !c.env.TURNSTILE_SECRET_KEY;

  if (!turnstileDisabled && turnstileToken) {
    const isValid = await verifyTurnstile(turnstileToken, c.env.TURNSTILE_SECRET_KEY);
    if (!isValid) {
      return c.json({ error: "Turnstile verification failed" }, 403);
    }
  }

  const session = getSession(c.env, conversationId);
  const ledger = c.env.SPEND_LEDGER.get(c.env.SPEND_LEDGER.idFromName("global"));
  return handleChat(session, { conversationId, pinnedTables, messages }, {
    model:
      c.env.MODEL !== "deepseek" && c.env.AI_GATEWAY_API_KEY
        ? gptOssFromGateway({ apiKey: c.env.AI_GATEWAY_API_KEY })
        : deepseekFromBinding(c.env.AI),
    ledger,
    capUsd: parseCapUsd(c.env.DAILY_SPEND_CAP_USD),
  });
});

app.post("/api/reset", async (c) => {
  const { conversationId } = await c.req.json<ResetRequest>();
  const session = getSession(c.env, conversationId);
  return handleReset(session);
});

app.post("/api/restore", async (c) => {
  const { conversationId, snapshotId, messages } = await c.req.json<RestoreRequest>();
  const session = getSession(c.env, conversationId);
  return handleRestore(session, { conversationId, snapshotId, messages });
});

export default app;
