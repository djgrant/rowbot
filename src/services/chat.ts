import { buildPanelsPrompt, buildSystemPrompt, buildWikipediaTermsPrompt, withReference } from "../config/prompts.ts";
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

/** Tables the infographic draws, made by querying the base tables. */
export const PANEL_PREFIX = "panel_";
const isPanel = (name: string) => name.startsWith(PANEL_PREFIX);
// Enough rows and text for the panels call to see what's there and read headlines off it.
const MAX_ROWS_SHOWN = 40;
const MAX_CELL_SHOWN = 120;

function baseTables(snapshot: DbSnapshot): DbSnapshot {
  return Object.fromEntries(Object.entries(snapshot).filter(([name]) => !isPanel(name)));
}

/** The base tables with their columns, links and rows, for the call that draws panels from them. */
export function formatTableData(snapshot: DbSnapshot): string {
  const literal = (v: unknown) => {
    if (v === null || v === undefined) return "NULL";
    if (typeof v === "number") return String(v);
    const text = String(v);
    return `'${(text.length > MAX_CELL_SHOWN ? `${text.slice(0, MAX_CELL_SHOWN)}…` : text).replace(/'/g, "''")}'`;
  };
  return Object.entries(baseTables(snapshot))
    .map(([name, { schema, rows, foreignKeys }]) => {
      const cols = schema.map((c: { name: string; type: string; pk?: number }) => {
        const fk = foreignKeys?.find((f) => f.from === c.name);
        return `${c.name} ${c.type}${c.pk ? " PRIMARY KEY" : ""}${fk ? ` REFERENCES ${fk.table}(${fk.to})` : ""}`;
      });
      const shown = rows.slice(0, MAX_ROWS_SHOWN).map((r) => `  (${schema.map((c: { name: string }) => literal(r[c.name])).join(", ")})`);
      const more = rows.length > shown.length ? [`  ... ${rows.length - shown.length} more rows`] : [];
      return [`${name} (${cols.join(", ")}): ${rows.length} rows`, ...shown, ...more].join("\n");
    })
    .join("\n\n");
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
const UNIQUE_ERROR = /UNIQUE constraint failed/i;
const PLAIN_INSERT = /^\s*insert\s+into\b/i;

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
    let result = await this.db.executeSQL(statement);
    // A repeated name in a multi-row insert fails every row; keeping the first of each is what was meant.
    if (!result.success && UNIQUE_ERROR.test(result.error ?? "") && PLAIN_INSERT.test(statement)) {
      const lenient = statement.replace(PLAIN_INSERT, "INSERT OR IGNORE INTO");
      const retried = await this.db.executeSQL(lenient);
      if (retried.success) {
        console.warn("Skipped repeated rows", { error: result.error });
        statement = lenient;
        result = retried;
      }
    }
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
  allowed: (target: string | null) => boolean = () => true,
  lint: (statement: string) => string | undefined = () => undefined,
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
      if (!allowed(target)) {
        console.warn("Skipped a statement outside the pass's tables", { statement });
        continue;
      }
      if (target !== lastTarget) await onProgress();
      lastTarget = target;
      const objection = lint(statement);
      if (objection) return { statement, error: objection };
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

/** Runs a pass, then continues it from each failed statement until it succeeds or runs out of retries. */
async function runWithRetries(
  access: ModelAccess,
  db: DatabaseAdapter,
  input: CompletionInput,
  runner: StatementRunner,
  onProgress: () => Promise<void>,
  onRetry: (event: RetryEvent, failure: { statement: string; error: string }, attempt: number) => void,
  remaining: string,
  allowed?: (target: string | null) => boolean,
  lint?: (statement: string) => string | undefined,
): Promise<PassResult> {
  const conversation = [...input.messages];
  const start = runner.executed.length;
  let pass = await runPass(access, input, runner, onProgress, allowed, lint);
  for (let attempt = 1; pass.failure && attempt <= MAX_RETRIES; attempt++) {
    const { statement, error } = pass.failure;
    console.warn("SQL statement failed", { attempt, statement, error });
    onRetry({ attempt, maxRetries: MAX_RETRIES, error }, pass.failure, attempt);
    // Continue from the failed statement instead of regenerating everything.
    // Naming the tables so far stops the model treating the fix as the whole answer.
    const made = Object.keys(await db.getSnapshot()).filter((t) => (allowed ? allowed(t) : !isPanel(t)));
    conversation.push(
      { role: "assistant", content: joinStatements([...runner.executed.slice(start), statement]) },
      {
        role: "user",
        content: `The last statement failed: ${error}\nEvery statement before it ran and is already in the database${made.length ? ` (tables: ${made.join(", ")})` : ""}. Output a corrected version of the failed statement, then ${remaining}. Do not repeat statements that already ran.`,
      },
    );
    pass = await runPass(access, { ...input, messages: conversation }, runner, onProgress, allowed, lint);
  }
  if (pass.failure) console.warn("Gave up after retries", pass.failure);
  return pass;
}

// Numbers a panel makes up from the tables' shape rather than reading from them.
const COUNT_OF_TABLE = /\(\s*select\s+count\s*\(\s*\*?\s*\)\s+from\s+["'`\[]?\w+["'`\]]?\s*\)/i;
const LENGTH_OF_TEXT = /\blength\s*\(/i;
const COUNT = /\bcount\s*\(/i;
const GROUP_BY = /\bgroup\s+by\b/i;

/** Why a panel would chart something that isn't a fact about the subject, if it would. */
function lintPanel(statement: string): string | undefined {
  if (COUNT_OF_TABLE.test(statement)) {
    return "A panel can't chart how many rows a table has: that counts the answer, not the subject. Chart numbers stored in the tables, or counts of links per thing with GROUP BY, or use a different visual.";
  }
  if (LENGTH_OF_TEXT.test(statement)) return "A panel can't chart the length of text; chart numbers stored in the tables.";
  if (COUNT.test(statement) && !GROUP_BY.test(statement)) {
    return "A panel can't make a headline figure of how many rows a query returns: that counts the answer, not the subject. Count links per thing with GROUP BY, chart numbers stored in the tables, or use a different visual.";
  }
  return undefined;
}

/** The user's requests, latest last, for the call that draws the panels. */
function formatRequests(messages: ChatMessage[]): string {
  const requests = messages.filter((m) => m.role === "user").map((m) => m.content);
  const latest = requests.pop() ?? "";
  return [...requests.map((r) => `Earlier: ${JSON.stringify(r)}`), `Latest question: ${JSON.stringify(latest)}`].join("\n");
}

export async function handleChatStream(
  db: DatabaseAdapter,
  messages: ChatMessage[],
  access: ModelAccess,
  pinnedTables?: string[],
): Promise<ReadableStream> {
  const snapshot = await db.getSnapshot();
  const tableInfo = formatTableInfo(baseTables(snapshot));
  const userMessages = getUserMessages(messages);
  const pinned = new Set(pinnedTables ?? []);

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
      let debugInfo: RetryDebugInfo | undefined;
      const onRetry = (event: RetryEvent, failure: { statement: string; error: string }, attempt: number) => {
        debugInfo ??= { attemptedFix: true, originalSql: failure.statement, originalError: failure.error, attempts: 0 };
        debugInfo.attempts = attempt;
        send("retry", event);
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

        // First the base tables: the facts of the answer, modelled as a database.
        const systemPrompt = buildSystemPrompt(tableInfo, formatPinnedInfo(pinnedTables));
        const conversation: ModelMessage[] = [...userMessages];
        const latest = conversation.at(-1);
        if (reference.text && latest) {
          conversation[conversation.length - 1] = { ...latest, content: withReference(reference.text, latest.content) };
        }
        const modelled = await runWithRetries(
          access,
          db,
          // Modelling the subject is the design work, so it gets more thought than the other calls.
          { system: systemPrompt, messages: conversation, effort: "medium" },
          runner,
          onProgress,
          onRetry,
          "every remaining table the answer needs, with its rows, so it still models the whole subject in 3-7 tables",
          (target) => !target || !isPanel(target),
        );

        // Then the panels, drawn afresh from the base tables as they now stand.
        send("status", { status: "designing" } as StatusEvent);
        for (const name of Object.keys(await db.getSnapshot())) {
          if (isPanel(name) && !pinned.has(name)) await runner.run(`DROP TABLE IF EXISTS "${name}"`);
        }
        const base = await db.getSnapshot();
        const panelsPrompt = buildPanelsPrompt(
          formatRequests(messages),
          formatTableData(base),
          formatPinnedInfo(pinnedTables?.filter(isPanel)),
        );
        const drawn = await runWithRetries(
          access,
          db,
          { system: panelsPrompt, messages: [{ role: "user", content: "Write the panels for the latest question." }] },
          runner,
          onProgress,
          onRetry,
          "the remaining panels, so there are 3-5 in all",
          (target) => !!target && isPanel(target),
          lintPanel,
        );
        const pass = drawn.failure ? drawn : modelled;

        const stillBlocked = await runner.retryBlockedDrops();
        if (stillBlocked.length > 0) console.warn("DROP TABLE blocked by foreign keys", { stillBlocked });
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
