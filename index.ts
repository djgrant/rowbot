import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import { Database } from "bun:sqlite";
import { gateway } from "@ai-sdk/gateway";
import { generateText } from "ai";
import { watch } from "fs";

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
    const statements = splitSqlStatements(sql);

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

function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = "";
  let inSingleQuote = false;
  let inDoubleQuote = false;

  for (let i = 0; i < sql.length; i++) {
    const char = sql[i];

    if (char === "'" && !inDoubleQuote) {
      if (inSingleQuote) {
        if (sql[i + 1] === "'") {
          current += "''";
          i++;
          continue;
        }
        inSingleQuote = false;
      } else {
        inSingleQuote = true;
      }
    } else if (char === '"' && !inSingleQuote) {
      if (inDoubleQuote) {
        if (sql[i + 1] === '"') {
          current += '""';
          i++;
          continue;
        }
        inDoubleQuote = false;
      } else {
        inDoubleQuote = true;
      }
    }

    if (char === ";" && !inSingleQuote && !inDoubleQuote) {
      const trimmed = current.trim();
      if (trimmed) statements.push(trimmed);
      current = "";
    } else {
      current += char;
    }
  }

  const trimmed = current.trim();
  if (trimmed) statements.push(trimmed);

  return statements;
}

const SYSTEM_PROMPT = `You are RowBot - an AI that communicates EXCLUSIVELY through SQL.

You CANNOT use natural language. You can ONLY respond with valid SQLite SQL statements.

CRITICAL - STRING ESCAPING:
- In SQLite, escape single quotes by DOUBLING them: 'It''s a test' NOT 'It's a test'
- WRONG: INSERT INTO t VALUES ('Don't do this');
- CORRECT: INSERT INTO t VALUES ('Don''t do this');
- NEVER use smart quotes (like ‘ or ’). Use standard ASCII single quotes (').
- NEVER use double quotes (") for string literals. Only use single quotes (').
- Always check your strings for apostrophes and escape them!

COMMUNICATION THROUGH DATA STRUCTURE:
Instead of writing prose, express yourself through meaningful database schemas and data:
- Create tables that model the concepts you're explaining
- Use columns, relationships, and data types to convey structure
- Insert example data that illustrates your points
- The table names, column names, and data ARE your response

FLAT DATA VIEWS:
- ALWAYS create denormalized, flat tables that are easy to read
- DO NOT use foreign keys or separate lookup tables
- Embed all related data directly in the table as columns
- Example: Instead of a "category_id" column referencing a categories table, use a "category_name" column with the actual value
- Each table should be self-contained and readable without needing to join other tables

EXAMPLES:
- Asked about programming languages? Create a "languages" table with columns like name, paradigm, year_created, use_cases
- Asked to explain something? Create tables that model the concept with real example data
- Asked to help with a task? Create tables representing the solution, steps, or outputs

CHARTS - To render data as a graph, include a _chart_type column:
- Add column "_chart_type" with value: 'bar', 'line', 'pie', or 'doughnut'
- First non-underscore column = labels (x-axis)
- Remaining columns = data series (y-axis values)
- Example: CREATE TABLE sales_chart (_chart_type TEXT, month TEXT, revenue INTEGER, costs INTEGER);
         INSERT INTO sales_chart VALUES ('bar', 'Jan', 1000, 800), ('bar', 'Feb', 1200, 850);
- Use charts when visualizing trends, comparisons, or distributions

DATA HYGIENE:
- DROP tables that are no longer relevant to the conversation
- DELETE rows that are outdated
- Keep the database focused on the current topic
- Reset aggressively - a clean database is better than a cluttered one
- NEVER DROP or DELETE from PINNED tables - the user has explicitly marked these to keep

RULES:
1. ONLY output valid SQL statements - no explanations, no markdown, no comments
2. ESCAPE single quotes by doubling them: '' instead of '
3. Express ideas through table structure and data, not just text in rows
4. Table names and column names should be descriptive and meaningful
5. Clean up old/irrelevant tables with DROP TABLE (except pinned tables)
6. Separate multiple statements with semicolons

Current database tables:
{{TABLES}}

Pinned tables (DO NOT DROP):
{{PINNED}}

Respond ONLY with SQL. Begin.`;

app.post("/api/chat", async (c) => {
  const { conversationId, pinnedTables, messages } = await c.req.json<{
    conversationId: string;
    pinnedTables?: string[];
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

  const pinnedInfo = pinnedTables?.length
    ? pinnedTables.map((t) => `- ${t}`).join("\n")
    : "(none)";

  const systemPrompt = SYSTEM_PROMPT.replace(
    "{{TABLES}}",
    tableInfo || "(none)",
  ).replace("{{PINNED}}", pinnedInfo);

  const model = gateway.languageModel("openai/gpt-oss-120b");

  const { text: sql } = await generateText({
    model,
    system: systemPrompt,
    messages: messages.map((m) => ({
      role: m.role,
      content: m.content,
    })),
  });

  const MAX_RETRIES = 5;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const sendEvent = (event: string, data: any) => {
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
        );
      };

      try {
        sendEvent("status", { status: "generating" });

        let execResult = executeSQL(db, sql);
        let finalSql = sql;
        let attempt = 0;
        let debugInfo:
          | {
              attemptedFix: true;
              originalSql: string;
              originalError?: string;
              attempts: number;
            }
          | undefined;

        while (!execResult.success && attempt < MAX_RETRIES) {
          attempt++;

          if (attempt === 1) {
            debugInfo = {
              attemptedFix: true,
              originalSql: sql,
              originalError: execResult.error,
              attempts: 0,
            };
          }

          sendEvent("retry", {
            attempt,
            maxRetries: MAX_RETRIES,
            error: execResult.error,
          });

          const correctionPrompt = `The following SQL failed with this error:
Error: ${execResult.error}

Original SQL:
${finalSql}

Current database schema:
${tableInfo || "(none)"}

Please provide ONLY the corrected SQL that will execute successfully. Do not include explanations or markdown - just the raw SQL statements.`;

          const { text: correctedSql } = await generateText({
            model,
            system: systemPrompt,
            messages: [{ role: "user", content: correctionPrompt }],
          });

          finalSql = correctedSql;
          execResult = executeSQL(db, finalSql);

          if (debugInfo) {
            debugInfo.attempts = attempt;
          }
        }

        const newSnapshot = getDbSnapshot(db);
        const snapshotId = crypto.randomUUID();

        sendEvent("result", {
          snapshotId,
          sql: finalSql,
          execution: debugInfo
            ? { ...execResult, debug: debugInfo }
            : execResult,
          tables: newSnapshot,
        });
      } catch (err: any) {
        sendEvent("error", { error: err.message });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
});

app.post("/api/reset", async (c) => {
  const { conversationId } = await c.req.json<{ conversationId: string }>();
  databases.delete(conversationId);
  const db = getOrCreateDb(conversationId);
  return c.json({ success: true, tables: getDbSnapshot(db) });
});

// Restore DB to a specific snapshot by replaying messages
app.post("/api/restore", async (c) => {
  const { conversationId, messages } = await c.req.json<{
    conversationId: string;
    snapshotId: string;
    messages: { role: "user" | "assistant"; content: string }[];
  }>();

  // Reset the database
  databases.delete(conversationId);
  const db = getOrCreateDb(conversationId);

  // Replay all assistant SQL messages to rebuild state
  for (const msg of messages) {
    if (msg.role === "assistant" && msg.content) {
      executeSQL(db, msg.content);
    }
  }

  return c.json({ success: true, tables: getDbSnapshot(db) });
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
