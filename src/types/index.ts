export type DbSnapshot = Record<string, {
  schema: any[];
  rows: any[];
}>;

export interface SqlExecutionResult {
  success: boolean;
  error?: string;
  results?: any[];
}

export interface DatabaseAdapter {
  getSnapshot(): Promise<DbSnapshot> | DbSnapshot;
  executeSQL(sql: string): Promise<SqlExecutionResult> | SqlExecutionResult;
  reset(): Promise<DbSnapshot> | DbSnapshot;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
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

export type SseEventType = "status" | "retry" | "result" | "error";

export interface StatusEvent {
  status: "generating";
}

export interface RetryEvent {
  attempt: number;
  maxRetries: number;
  error?: string;
}

export interface ResultEvent {
  snapshotId: string;
  snapshotHash?: string;
  tableNames?: string[];
  sql: string;
  execution: SqlExecutionResult & { debug?: RetryDebugInfo };
  tables: DbSnapshot;
}

export interface ErrorEvent {
  error: string;
}
