/**
 * Database snapshot structure - maps table names to their schema and rows
 */
export type DbSnapshot = Record<string, {
  schema: any[];
  rows: any[];
}>;

/**
 * Result of executing SQL statements
 */
export interface SqlExecutionResult {
  success: boolean;
  error?: string;
  results?: any[];
}

/**
 * Database adapter interface - abstraction for different SQL backends
 */
export interface DatabaseAdapter {
  getSnapshot(): Promise<DbSnapshot> | DbSnapshot;
  executeSQL(sql: string): Promise<SqlExecutionResult> | SqlExecutionResult;
  reset(): Promise<DbSnapshot> | DbSnapshot;
}

/**
 * Chat message structure
 */
export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/**
 * Chat request body
 */
export interface ChatRequest {
  conversationId: string;
  pinnedTables?: string[];
  turnstileToken?: string;
  messages: ChatMessage[];
}

/**
 * Reset request body
 */
export interface ResetRequest {
  conversationId: string;
}

/**
 * Restore request body
 */
export interface RestoreRequest {
  conversationId: string;
  snapshotId: string;
  messages: ChatMessage[];
}

/**
 * Debug info for retry attempts
 */
export interface RetryDebugInfo {
  attemptedFix: true;
  originalSql: string;
  originalError?: string;
  attempts: number;
}

/**
 * SSE event types
 */
export type SseEventType = 
  | "status"
  | "retry"
  | "result"
  | "error";

/**
 * SSE event data structures
 */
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
