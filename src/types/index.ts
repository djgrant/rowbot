export interface ForeignKey {
  from: string;
  table: string;
  to: string;
}

export type DbSnapshot = Record<string, {
  schema: any[];
  rows: any[];
  foreignKeys?: ForeignKey[];
}>;

export interface SqlExecutionResult {
  success: boolean;
  error?: string;
  results?: any[];
}

export interface DatabaseAdapter {
  getSnapshot(): Promise<DbSnapshot>;
  executeSQL(sql: string): Promise<SqlExecutionResult>;
  reset(): Promise<DbSnapshot>;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  /** On user messages: titles of the Wikipedia articles used to answer it. */
  sources?: string[];
}

export interface ChatRequest {
  conversationId: string;
  pinnedTables?: string[];
  turnstileToken?: string;
  messages: ChatMessage[];
}

export interface ResetRequest {
  conversationId: string;
}

export interface RestoreRequest {
  conversationId: string;
  snapshotId: string;
  messages: ChatMessage[];
}

export interface RetryDebugInfo {
  attemptedFix: true;
  originalSql: string;
  originalError?: string;
  attempts: number;
}

export type StatusEvent =
  | { status: "generating" }
  /** Fetching Wikipedia articles for these search terms. */
  | { status: "researching"; terms: string[] }
  /** Drawing the infographic's panels from the base tables. */
  | { status: "designing" };

export interface RetryEvent {
  attempt: number;
  maxRetries: number;
  error?: string;
}

/** Wikipedia URLs keyed by the cell text they link. */
export type CellLinks = Record<string, string>;

export interface ProgressEvent {
  tableNames: string[];
  tables: DbSnapshot;
  links: CellLinks;
}

export interface ResultEvent {
  snapshotId: string;
  snapshotHash?: string;
  tableNames?: string[];
  sql: string;
  execution: SqlExecutionResult & { debug?: RetryDebugInfo };
  tables: DbSnapshot;
  /** Wikipedia articles given to the model as reference material. */
  sources: Source[];
  links: CellLinks;
}

export interface Source {
  title: string;
  url: string;
}

export interface ErrorEvent {
  error: string;
}
