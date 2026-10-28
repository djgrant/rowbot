import { buildSystemPrompt, buildWikipediaTermsPrompt, withReference } from "../config/prompts.ts";
import { isFenceLine, type CompletionInput, type ModelClient, type ModelMessage, type TokenUsage } from "./model.ts";
import { actualCostUsd, SpendCapError, utcDay, worstCaseCostUsd, type SpendLedger } from "./spend.ts";
import { takeCompleteStatements } from "../utils/sql.ts";
import { articlesToFetch, cellLinks, fetchArticles, formatArticles, linkIndex, parseTermChoice } from "./wikipedia.ts";
import type {
  DatabaseAdapter,
  DbSnapshot,
  ChatMessage,
  RetryDebugInfo,
  StatusEvent,
  RetryEvent,
  ProgressEvent,
  ResultEvent,
  ErrorEvent,
  Source,
} from "../types/index.ts";

const MAX_RETRIES = 3;
const ENCODER = new TextEncoder();

function encodeEvent(event: string, data: unknown): Uint8Array {
  return ENCODER.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

async function hashSnapshot(snapshot: DbSnapshot): Promise<string> {
  const sorted = Object.entries(snapshot)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, table]) => `${name}:${JSON.stringify(table)}`)
    .join("|");

  const hashBuffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sorted));
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 16);
}

export function formatTableInfo(snapshot: DbSnapshot): string {
  return Object.entries(snapshot)
    .map(([name, { schema }]) => {
      const cols = schema.map((c: { name: string; type: string }) => `${c.name} ${c.type}`).join(", ");
      return `- ${name}(${cols})`;
    })
    .join("\n");
}

export function formatPinnedInfo(pinnedTables?: string[]): string {
  if (!pinnedTables?.length) return "(none)";
  return pinnedTables.map((t) => `- ${t}`).join("\n");
}

function getUserMessages(messages: ChatMessage[]): ModelMessage[] {
  const userMessages = messages.filter((m) => m.role === "user");
  if (userMessages.length === 0) {
    const last = messages.at(-1);
    if (last) return [{ role: "user", content: last.content }];
    return [];
  }
  return userMessages.map((m) => ({ role: "user", content: m.content }));
}

export interface ModelAccess {
  model: ModelClient;
  ledger: SpendLedger;
  capUsd: number;
}

/** Streams a completion, holding its worst-case cost against the daily cap until it finishes. */
async function* meteredStream(access: ModelAccess, input: CompletionInput): AsyncGenerator<string> {
  const day = utcDay();
  const reservedUsd = worstCaseCostUsd(access.model.pricing, input);
  const { ok } = await access.ledger.reserve(day, reservedUsd, access.capUsd);
  if (!ok) throw new SpendCapError(access.capUsd);

  let usage: TokenUsage | null = null;
  try {
    for await (const delta of access.model.stream(input, (u) => (usage = u))) {
      yield delta;
    }
  } finally {
    await access.ledger.settle(day, reservedUsd, actualCostUsd(access.model.pricing, input, usage));
  }
}

/**
 * Asks the model which Wikipedia articles would help, then fetches them.
 * Returns no articles when none are relevant or the lookup fails, so the turn goes ahead without them.
 */
async function lookUpReference(
  access: ModelAccess,
  tableInfo: string,
  messages: ChatMessage[],
  onFetching: (terms: string[]) => void,
): Promise<{ text: string; sources: Source[]; links: Map<string, string> }> {
  const none = { text: "", sources: [], links: new Map<string, string>() };
  const input = { system: buildWikipediaTermsPrompt(tableInfo), messages: [termRequest(messages)] };
  try {
    let output = "";
    for await (const delta of meteredStream(access, input)) {
      output += delta;
    }
    const choice = parseTermChoice(output);
    const terms = articlesToFetch(choice, lastSources(messages));
    if (terms.length === 0) return none;
    onFetching(terms);
    const articles = await fetchArticles(terms);
    console.info("Wikipedia reference", { ...choice, fetched: terms, articles: articles.map((a) => a.title) });
    return {
      text: formatArticles(articles),
      sources: articles.map(({ title, url }) => ({ title, url })),
      links: linkIndex(articles),
    };
  } catch (err) {
    if (err instanceof SpendCapError) throw err;
    console.warn("Wikipedia reference lookup failed", err);
    return none;
  }
}

/** Articles behind the most recent earlier turn that had any; follow-ups carry them forward. */
function lastSources(messages: ChatMessage[]): string[] {
  const earlier = messages.filter((m) => m.role === "user").slice(0, -1);
  return earlier.findLast((m) => m.sources?.length)?.sources ?? [];
}

/**
 * Lays the conversation out for the term call as one message, so it reads
 * the latest request in light of earlier ones and the articles that answered them.
 */
function termRequest(messages: ChatMessage[]): ModelMessage {
  const requests = messages.filter((m) => m.role === "user");
  const latest = requests.at(-1)?.content ?? "";
  const earlier = requests.slice(0, -1);
  if (earlier.length === 0) return { role: "user", content: `Request: ${JSON.stringify(latest)}` };

  const used = lastSources(messages);
  const sections = [
    `Earlier requests:\n${earlier.map((m) => `- ${JSON.stringify(m.content)}`).join("\n")}`,
    used.length ? `Articles the conversation already used:\n${used.map((t) => `- ${t}`).join("\n")}` : "",
    `Latest request: ${JSON.stringify(latest)}`,
  ];
  return { role: "user", content: sections.filter(Boolean).join("\n\n") };
}

interface PassResult {
  failure?: { statement: string; error: string };
}

const DROP_TABLE = /^drop\s+table\b/i;
const STATEMENT_TARGET =
  /^(?:create\s+table(?:\s+if\s+not\s+exists)?|insert(?:\s+or\s+\w+)?\s+into|update|delete\s+from|drop\s+table(?:\s+if\s+exists)?|alter\s+table)\s+["'`\[]?([\w]+)/i;

/** The table a statement writes to, if it can be read off the statement. */
function statementTarget(statement: string): string | null {
  return statement.match(STATEMENT_TARGET)?.[1]?.toLowerCase() ?? null;
}
const FOREIGN_KEY_ERROR = /FOREIGN KEY constraint failed/i;

/**
 * Runs statements in order and records the ones that succeed.
 * A DROP TABLE blocked by tables that still reference it is held and retried
 * after later drops, so the model doesn't have to get drop order right.
 */
class StatementRunner {
  readonly executed: string[] = [];
  private blockedDrops: string[] = [];

  constructor(private db: DatabaseAdapter) {}

  async run(statement: string): Promise<PassResult["failure"]> {
    const result = await this.db.executeSQL(statement);
    if (!result.success) {
      const error = result.error ?? "SQL failed";
      if (DROP_TABLE.test(statement) && FOREIGN_KEY_ERROR.test(error)) {
        this.blockedDrops.push(statement);
        return undefined;
      }
      const blocked = this.blockedDrops.length
        ? ` (These drops are still blocked because other tables reference them: ${this.blockedDrops.join("; ")}. Drop the referencing tables first.)`
        : "";
      return { statement, error: error + blocked };
    }
    this.executed.push(statement);
    if (DROP_TABLE.test(statement)) await this.retryBlockedDrops();
    return undefined;
  }

  /** Retries held drops until none succeed. Returns the ones still blocked. */
  async retryBlockedDrops(): Promise<string[]> {
    let progressed = true;
    while (progressed && this.blockedDrops.length > 0) {
      progressed = false;
      for (const statement of [...this.blockedDrops]) {
        if ((await this.db.executeSQL(statement)).success) {
          this.blockedDrops.splice(this.blockedDrops.indexOf(statement), 1);
          this.executed.push(statement);
          progressed = true;
        }
      }
    }
    return [...this.blockedDrops];
  }
}

/**
 * Executes each statement as soon as the model finishes writing it.
 * Progress is reported when the model moves on to a different table, so the
 * client never renders a table mid-insert. Stops reading (and cancels generation) at the
 * first failing statement.
 */
async function runPass(
  access: ModelAccess,
  input: CompletionInput,
  runner: StatementRunner,
  onProgress: () => Promise<void>,
): Promise<PassResult> {
  let lineBuffer = "";
  let sqlBuffer = "";
  let lastTarget: string | null = null;

  const executeComplete = async (flush: boolean): Promise<PassResult["failure"]> => {
    const { statements, rest } = takeCompleteStatements(sqlBuffer);
    sqlBuffer = rest;
    if (flush && rest.trim()) {
      statements.push(rest.trim());
      sqlBuffer = "";
    }
    for (const statement of statements) {
      const target = statementTarget(statement);
      if (target !== lastTarget) await onProgress();
      lastTarget = target;
      const failure = await runner.run(statement);
      if (failure) return failure;
    }
    return undefined;
  };

  for await (const delta of meteredStream(access, input)) {
    lineBuffer += delta;
    const lines = lineBuffer.split("\n");
    lineBuffer = lines.pop() ?? "";
    if (lines.length === 0) continue;
    for (const line of lines) {
      if (!isFenceLine(line)) sqlBuffer += fixQuoteEscapes(line) + "\n";
    }
    const failure = await executeComplete(false);
    if (failure) return { failure };
  }
  if (!isFenceLine(lineBuffer)) sqlBuffer += fixQuoteEscapes(lineBuffer);
  const failure = await executeComplete(true);
  return failure ? { failure } : {};
}

/** Models often write MySQL-style \' escapes; SQLite only understands ''. */
function fixQuoteEscapes(line: string): string {
  return line.replace(/\\'/g, "''");
}

function joinStatements(statements: string[]): string {
  return statements.map((s) => `${s};`).join("\n");
}

export async function handleChatStream(
  db: DatabaseAdapter,
  messages: ChatMessage[],
  access: ModelAccess,
  pinnedTables?: string[],
): Promise<ReadableStream> {
  const snapshot = await db.getSnapshot();
  const tableInfo = formatTableInfo(snapshot);
  const userMessages = getUserMessages(messages);

  return new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => controller.enqueue(encodeEvent(event, data));

      const runner = new StatementRunner(db);
      let reportedCount = 0;
      let linkTargets = new Map<string, string>();
      const onProgress = async () => {
        if (runner.executed.length === reportedCount) return;
        reportedCount = runner.executed.length;
        // Tables still waiting for their INSERTs are held back until they have rows.
        const tables = Object.fromEntries(
          Object.entries(await db.getSnapshot()).filter(([, table]) => table.rows.length > 0),
        );
        send("progress", {
          tableNames: Object.keys(tables),
          tables,
          links: cellLinks(tables, linkTargets),
        } as ProgressEvent);
      };

      try {
        send("status", { status: "generating" } as StatusEvent);

        let researched = false;
        const reference = await lookUpReference(access, tableInfo, messages, (terms) => {
          researched = true;
          send("status", { status: "researching", terms } as StatusEvent);
        });
        if (researched) send("status", { status: "generating" } as StatusEvent);
        linkTargets = reference.links;
        const systemPrompt = buildSystemPrompt(tableInfo, formatPinnedInfo(pinnedTables));
        const conversation: ModelMessage[] = [...userMessages];
        const latest = conversation.at(-1);
        if (reference.text && latest) {
          conversation[conversation.length - 1] = { ...latest, content: withReference(reference.text, latest.content) };
        }
        let pass = await runPass(access, { system: systemPrompt, messages: conversation }, runner, onProgress);
        let debugInfo: RetryDebugInfo | undefined;

        for (let attempt = 1; pass.failure && attempt <= MAX_RETRIES; attempt++) {
          const { statement, error } = pass.failure;
          debugInfo ??= { attemptedFix: true, originalSql: statement, originalError: error, attempts: 0 };
          debugInfo.attempts = attempt;
          console.warn("SQL statement failed", { attempt, statement, error });
          send("retry", { attempt, maxRetries: MAX_RETRIES, error } as RetryEvent);

          // Continue from the failed statement instead of regenerating everything.
          // Naming the tables so far stops the model treating the fix as the whole answer.
          const made = Object.keys(await db.getSnapshot());
          conversation.push(
            { role: "assistant", content: joinStatements([...runner.executed, statement]) },
            {
              role: "user",
              content: `The last statement failed: ${error}\nEvery statement before it ran and is already in the database${made.length ? ` (tables: ${made.join(", ")})` : ""}. Output a corrected version of the failed statement, then every remaining statement the answer needs, so it still has 3-5 panels in all. Do not repeat statements that already ran.`,
            },
          );
          pass = await runPass(access, { system: systemPrompt, messages: conversation }, runner, onProgress);
        }

        const stillBlocked = await runner.retryBlockedDrops();
        if (stillBlocked.length > 0) console.warn("DROP TABLE blocked by foreign keys", { stillBlocked });
        if (pass.failure) console.warn("Gave up after retries", pass.failure);

        const newSnapshot = await db.getSnapshot();
        const execution = pass.failure ? { success: false, error: pass.failure.error } : { success: true };

        send("result", {
          snapshotId: crypto.randomUUID(),
          snapshotHash: await hashSnapshot(newSnapshot),
          tableNames: Object.keys(newSnapshot),
          sql: joinStatements(runner.executed),
          execution: debugInfo ? { ...execution, debug: debugInfo } : execution,
          tables: newSnapshot,
          sources: reference.sources,
          links: cellLinks(newSnapshot, linkTargets),
        } as ResultEvent);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Workers AI request failed";
        send("error", { error: message } as ErrorEvent);
      } finally {
        controller.close();
      }
    },
  });
}

export function getSseHeaders(): Record<string, string> {
  return {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive",
  };
}
