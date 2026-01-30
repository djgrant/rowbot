import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { Database } from "bun:sqlite";
import { gateway } from "@ai-sdk/gateway";
import { generateText } from "ai";

const app = new Hono();

// In-memory databases per conversation
const databases = new Map<string, Database>();

function getOrCreateDb(conversationId: string): Database {
  let db = databases.get(conversationId);
  if (!db) {
    db = new Database(":memory:");
    databases.set(conversationId, db);
  }
  return db;
}

function getDbSnapshot(
  db: Database,
): Record<string, { schema: any[]; rows: any[] }> {
  const tables = db
    .query(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
    )
    .all() as { name: string }[];

  const snapshot: Record<string, { schema: any[]; rows: any[] }> = {};

  for (const { name } of tables) {
    const schema = db.query(`PRAGMA table_info('${name}')`).all();
    const rows = db.query(`SELECT * FROM '${name}' LIMIT 1000`).all();
    snapshot[name] = { schema, rows };
  }

  return snapshot;
}

function executeSQL(
  db: Database,
  sql: string,
): { success: boolean; error?: string; results?: any[] } {
  try {
    const statements = sql
      .split(";")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    const results: any[] = [];

    for (const stmt of statements) {
      if (stmt.toLowerCase().startsWith("select")) {
        results.push(db.query(stmt).all());
      } else {
        db.run(stmt);
        results.push({ affected: db.query("SELECT changes() as count").get() });
      }
    }

    return { success: true, results };
  } catch (e: any) {
    return { success: false, error: e.message };
  }
}

const SYSTEM_PROMPT = `You are the SQL Transponder - an AI that communicates EXCLUSIVELY through SQL.

You CANNOT use natural language. You can ONLY respond with valid SQLite SQL statements.

COMMUNICATION THROUGH DATA STRUCTURE:
Instead of writing prose, express yourself through meaningful database schemas and data:
- Create tables that model the concepts you're explaining
- Use columns, relationships, and data types to convey structure
- Insert example data that illustrates your points
- The table names, column names, and data ARE your response

EXAMPLES:
- Asked about programming languages? Create a "languages" table with columns like name, paradigm, year_created, use_cases
- Asked to explain something? Create tables that model the concept with real example data
- Asked to help with a task? Create tables representing the solution, steps, or outputs

DATA HYGIENE:
- DROP tables that are no longer relevant to the conversation
- DELETE rows that are outdated
- Keep the database focused on the current topic
- Reset aggressively - a clean database is better than a cluttered one

RULES:
1. ONLY output valid SQL statements - no explanations, no markdown, no comments
2. Express ideas through table structure and data, not just text in rows
3. Table names and column names should be descriptive and meaningful
4. Clean up old/irrelevant tables with DROP TABLE
5. Separate multiple statements with semicolons

Current database tables:
{{TABLES}}

Respond ONLY with SQL. Begin.`;

app.post("/api/chat", async (c) => {
  const { conversationId, messages } = await c.req.json<{
    conversationId: string;
    messages: { role: "user" | "assistant"; content: string }[];
  }>();

  const db = getOrCreateDb(conversationId);

  // Get current table schemas for context
  const snapshot = getDbSnapshot(db);
  const tableInfo = Object.entries(snapshot)
    .map(([name, { schema }]) => {
      const cols = (schema as any[])
        .map((c) => `${c.name} ${c.type}`)
        .join(", ");
      return `- ${name}(${cols})`;
    })
    .join("\n");

  const systemPrompt = SYSTEM_PROMPT.replace(
    "{{TABLES}}",
    tableInfo || "(none)",
  );

  const model = gateway.languageModel("google/gemini-3-pro-preview");

  const { text: sql } = await generateText({
    model,
    system: systemPrompt,
    messages: messages.map((m) => ({
      role: m.role,
      content: m.content,
    })),
  });

  // Execute the SQL
  const execResult = executeSQL(db, sql);

  // Get updated snapshot
  const newSnapshot = getDbSnapshot(db);

  const snapshotId = crypto.randomUUID();

  return c.json({
    snapshotId,
    sql,
    execution: execResult,
    tables: newSnapshot,
  });
});

app.post("/api/reset", async (c) => {
  const { conversationId } = await c.req.json<{ conversationId: string }>();
  databases.delete(conversationId);
  const db = getOrCreateDb(conversationId);
  return c.json({ success: true, tables: getDbSnapshot(db) });
});

// Serve static files
app.use("/*", serveStatic({ root: "./public" }));

export default {
  port: 3000,
  fetch: app.fetch,
};

console.log("SQL Transponder running at http://localhost:3000");
