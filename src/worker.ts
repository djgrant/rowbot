import { Hono } from "hono";
import { gateway } from "@ai-sdk/gateway";
import { generateText } from "ai";
import { DurableObject } from "cloudflare:workers";

interface Env {
  SQL_SESSION: DurableObjectNamespace<SqlSessionV2>;
  TURNSTILE_SECRET_KEY: string;
  AI_GATEWAY_API_KEY: string;
}

// Legacy class - kept for migration compatibility
export class SqlSession extends DurableObject {}

// Durable Object for per-conversation SQLite
export class SqlSessionV2 extends DurableObject {
  private sql: SqlStorage;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
  }

  async getSnapshot(): Promise<Record<string, { schema: any[]; rows: any[] }>> {
    const tables = this.sql
      .exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'")
      .toArray() as { name: string }[];

    const snapshot: Record<string, { schema: any[]; rows: any[] }> = {};

    for (const { name } of tables) {
      const schema = this.sql.exec(`PRAGMA table_info('${name}')`).toArray();
      const rows = this.sql.exec(`SELECT * FROM '${name}' LIMIT 1000`).toArray();
      snapshot[name] = { schema, rows };
    }

    return snapshot;
  }

  async executeSQL(sql: string): Promise<{ success: boolean; error?: string; results?: any[] }> {
    try {
      const statements = splitSqlStatements(sql);

      const results: any[] = [];

      for (const stmt of statements) {
        if (stmt.toLowerCase().startsWith("select")) {
          results.push(this.sql.exec(stmt).toArray());
        } else {
          this.sql.exec(stmt);
          results.push({ affected: true });
        }
      }

      return { success: true, results };
    } catch (e: any) {
      return { success: false, error: e.message };
    }
  }

  async reset(): Promise<Record<string, { schema: any[]; rows: any[] }>> {
    const tables = this.sql
      .exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'")
      .toArray() as { name: string }[];

    for (const { name } of tables) {
      this.sql.exec(`DROP TABLE IF EXISTS '${name}'`);
    }

    return this.getSnapshot();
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

const app = new Hono<{ Bindings: Env }>();

app.post("/api/chat", async (c) => {
  const { conversationId, pinnedTables, turnstileToken, messages } = await c.req.json<{
    conversationId: string;
    pinnedTables?: string[];
    turnstileToken?: string;
    messages: { role: "user" | "assistant"; content: string }[];
  }>();

  // Validate Turnstile token
  if (turnstileToken) {
    const formData = new FormData();
    formData.append("secret", c.env.TURNSTILE_SECRET_KEY);
    formData.append("response", turnstileToken);

    const result = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: formData,
    });

    const outcome = await result.json<{ success: boolean }>();
    if (!outcome.success) {
      return c.json({ error: "Turnstile verification failed" }, 403);
    }
  }

  const id = c.env.SQL_SESSION.idFromName(conversationId);
  const session = c.env.SQL_SESSION.get(id);

  // Get current table schemas for context
  const snapshot = await session.getSnapshot();
  const tableInfo = Object.entries(snapshot)
    .map(([name, { schema }]) => {
      const cols = (schema as any[])
        .map((col) => `${col.name} ${col.type}`)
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

  const userHistory = messages.filter((m) => m.role === "user");
  const assistantPayload =
    userHistory.length > 0
      ? userHistory.map((m) => ({ role: "user", content: m.content }))
      : [{ role: "user", content: messages.at(-1)?.content ?? "" }];

  const assistantCall = (payload: { role: "user"; content: string }[]) =>
    generateText({
      model,
      system: systemPrompt,
      messages: payload,
    });

  const MAX_RETRIES = 5;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const sendEvent = (event: string, data: any) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      try {
        sendEvent("status", { status: "generating" });

        const { text: sql } = await assistantCall(assistantPayload);

        let execResult = await session.executeSQL(sql);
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

          sendEvent("retry", { attempt, maxRetries: MAX_RETRIES, error: execResult.error });

          const debugPrompt = `sql + error: ${finalSql} → ${execResult.error ?? "unknown error"}; please fix only the failing statement and return the corrected SQL.`;
          const { text: fixedSql } = await assistantCall([
            { role: "user", content: debugPrompt },
          ]);

          finalSql = fixedSql;
          execResult = await session.executeSQL(fixedSql);
          
          if (debugInfo) {
            debugInfo.attempts = attempt;
          }
        }

        const newSnapshot = await session.getSnapshot();
        const snapshotId = crypto.randomUUID();
        const snapshotHash = hashSnapshot(newSnapshot);
        const tableNames = Object.keys(newSnapshot);

        sendEvent("result", {
          snapshotId,
          snapshotHash,
          tableNames,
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

function hashSnapshot(
  snapshot: Record<string, { schema: any[]; rows: any[] }>,
): string {
  const sorted = Object.keys(snapshot)
    .sort()
    .map((name) => {
      const table = snapshot[name];
      return `${name}:${JSON.stringify({
        schema: table.schema,
        rows: table.rows,
      })}`;
    })
    .join("|");

  let hash = 0;
  for (let i = 0; i < sorted.length; i++) {
    hash = (hash << 5) - hash + sorted.charCodeAt(i);
    hash |= 0;
  }

  return (hash >>> 0).toString(16).padStart(8, "0");
}

app.post("/api/reset", async (c) => {
  const { conversationId } = await c.req.json<{ conversationId: string }>();
  
  const id = c.env.SQL_SESSION.idFromName(conversationId);
  const session = c.env.SQL_SESSION.get(id);
  const tables = await session.reset();
  
  return c.json({ success: true, tables });
});

app.post("/api/restore", async (c) => {
  const { conversationId, messages } = await c.req.json<{
    conversationId: string;
    snapshotId: string;
    messages: { role: "user" | "assistant"; content: string }[];
  }>();

  const id = c.env.SQL_SESSION.idFromName(conversationId);
  const session = c.env.SQL_SESSION.get(id);

  // Reset the database
  await session.reset();

  // Replay all assistant SQL messages to rebuild state
  for (const msg of messages) {
    if (msg.role === "assistant" && msg.content) {
      await session.executeSQL(msg.content);
    }
  }

  const tables = await session.getSnapshot();
  return c.json({ success: true, tables });
});

export default app;
