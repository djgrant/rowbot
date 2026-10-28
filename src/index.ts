import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { watch } from "fs";
import { BunSqliteAdapter, deleteDb, getOrCreateDb } from "./db/bun-sqlite.ts";
import { clairicFromEnv } from "./services/clairic.ts";
import { gptOssFromEnv } from "./services/gpt-oss.ts";
import { handleChat, handleReset, handleRestore } from "./routes/handlers.ts";
import type { ChatRequest, ResetRequest, RestoreRequest } from "./types/index.ts";

const app = new Hono();
const liveReloadClients = new Set<any>();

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
      clairic: clairicFromEnv({
        CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
        CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN,
        CLOUDFLARE_AUTH_TOKEN: process.env.CLOUDFLARE_AUTH_TOKEN,
      }),
      gpt: gptOssFromEnv({
        CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
        CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN,
        CLOUDFLARE_AUTH_TOKEN: process.env.CLOUDFLARE_AUTH_TOKEN,
      }),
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
  port: 3000,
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

if (!process.env.CLOUDFLARE_ACCOUNT_ID || !(process.env.CLOUDFLARE_API_TOKEN || process.env.CLOUDFLARE_AUTH_TOKEN)) {
  console.warn(
    "Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to call DeepSeek and Clairic from the local server.",
  );
}

console.log("RowBot running at http://localhost:3000");
