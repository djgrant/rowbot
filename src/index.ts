import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { watch } from "fs";
import { BunSqliteAdapter, deleteDb, getOrCreateDb } from "./db/bun-sqlite.ts";
import { handleChat, handleReset, handleRestore } from "./routes/handlers.ts";
import type {
  ChatRequest,
  ResetRequest,
  RestoreRequest,
} from "./types/index.ts";

const app = new Hono();

// Live reload WebSocket clients
const liveReloadClients = new Set<any>();

// Watch for file changes in development
if (process.env.NODE_ENV !== "production") {
  const watcher = watch(
    "./public",
    { recursive: true },
    (eventType, filename) => {
      console.log(`File changed: ${filename}`);
      // Notify all connected clients to reload
      liveReloadClients.forEach((ws) => {
        try {
          ws.send("reload");
        } catch (e) {
          liveReloadClients.delete(ws);
        }
      });
    },
  );
}

// Chat endpoint - SSE streaming
app.post("/api/chat", async (c) => {
  const { conversationId, pinnedTables, messages } =
    await c.req.json<ChatRequest>();
  const db = new BunSqliteAdapter(conversationId);
  return handleChat(db, { conversationId, pinnedTables, messages });
});

// Reset endpoint - clear all tables
app.post("/api/reset", async (c) => {
  const { conversationId } = await c.req.json<ResetRequest>();
  const db = new BunSqliteAdapter(conversationId);
  deleteDb(conversationId); // Remove from cache
  getOrCreateDb(conversationId); // Create fresh
  return handleReset(db);
});

// Restore endpoint - replay messages to rebuild state
app.post("/api/restore", async (c) => {
  const { conversationId, messages } = await c.req.json<RestoreRequest>();
  deleteDb(conversationId); // Reset the database
  const db = new BunSqliteAdapter(conversationId);
  return handleRestore(db, {
    conversationId,
    snapshotId: crypto.randomUUID(),
    messages,
  });
});

// Serve static files
app.use("/*", serveStatic({ root: "./public" }));

export default {
  port: 3000,
  fetch: app.fetch,
  websocket: {
    open(ws: any) {
      liveReloadClients.add(ws);
      console.log("Live reload client connected");
    },
    message(ws: any, message: string) {
      // No need to handle messages from client
    },
    close(ws: any) {
      liveReloadClients.delete(ws);
      console.log("Live reload client disconnected");
    },
  },
};

console.log("RowBot running at http://localhost:3000");
