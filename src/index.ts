import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { watch } from "fs";
import { BunSqliteAdapter, deleteDb, getOrCreateDb } from "./db/bun-sqlite.ts";
import { deepseekFromEnv } from "./services/deepseek.ts";
import { gptOssFromGateway } from "./services/gpt-oss.ts";
import { InMemorySpendLedger, parseCapUsd } from "./services/spend.ts";
import { handleChat, handleReset, handleRestore } from "./routes/handlers.ts";
import type { ChatRequest, ResetRequest, RestoreRequest } from "./types/index.ts";

const app = new Hono();
const liveReloadClients = new Set<any>();
const spendLedger = new InMemorySpendLedger();

if (process.env.NODE_ENV !== "production") {
  watch("./dist/public", { recursive: true }, (eventType, filename) => {
    console.log(`File changed: ${filename}`);
    liveReloadClients.forEach((ws) => {
      try {
        ws.send("reload");
      } catch {
        liveReloadClients.delete(ws);
      }
    });
  });
}

app.post("/api/chat", async (c) => {
  const { conversationId, pinnedTables, messages } = await c.req.json<ChatRequest>();
  const db = new BunSqliteAdapter(conversationId);
  return handleChat(
    db,
    { conversationId, pinnedTables, messages },
    {
      model:
        process.env.MODEL !== "deepseek" && process.env.AI_GATEWAY_API_KEY
          ? gptOssFromGateway({ apiKey: process.env.AI_GATEWAY_API_KEY })
          : deepseekFromEnv({
              CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
              CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN,
              CLOUDFLARE_AUTH_TOKEN: process.env.CLOUDFLARE_AUTH_TOKEN,
            }),
      ledger: spendLedger,
      capUsd: parseCapUsd(process.env.DAILY_SPEND_CAP_USD),
    },
  );
});

app.post("/api/reset", async (c) => {
  const { conversationId } = await c.req.json<ResetRequest>();
  deleteDb(conversationId);
  const db = new BunSqliteAdapter(conversationId);
  return handleReset(db);
});

app.post("/api/restore", async (c) => {
  const { conversationId, messages } = await c.req.json<RestoreRequest>();
  deleteDb(conversationId);
  const db = new BunSqliteAdapter(conversationId);
  return handleRestore(db, {
    conversationId,
    snapshotId: crypto.randomUUID(),
    messages,
  });
});

app.use("/*", serveStatic({ root: "./dist/public" }));

export default {
  port: Number(process.env.PORT) || 3000,
  fetch: app.fetch,
  websocket: {
    open(ws: any) {
      liveReloadClients.add(ws);
      console.log("Live reload client connected");
    },
    message() {},
    close(ws: any) {
      liveReloadClients.delete(ws);
      console.log("Live reload client disconnected");
    },
  },
};

if (
  !process.env.AI_GATEWAY_API_KEY &&
  (!process.env.CLOUDFLARE_ACCOUNT_ID || !(process.env.CLOUDFLARE_API_TOKEN || process.env.CLOUDFLARE_AUTH_TOKEN))
) {
  console.warn(
    "Set AI_GATEWAY_API_KEY for gpt-oss, or CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN for DeepSeek.",
  );
}

console.log(`RowBot running at http://localhost:${Number(process.env.PORT) || 3000}`);
