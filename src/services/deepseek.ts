/**
 * Direct Workers AI client for @cf/deepseek-ai/deepseek-v4.1-flash-1017.
 * The Worker uses the AI binding. The local server uses the REST API.
 * Neither path goes through AI Gateway.
 */

export const DEEPSEEK_MODEL_ID = "@cf/deepseek-ai/deepseek-v4.1-flash-1017";

// https://developers.cloudflare.com/workers-ai/models/deepseek-v4.1-flash-1017/
export const USD_PER_INPUT_TOKEN = 0.3 / 1_000_000;
export const USD_PER_OUTPUT_TOKEN = 1.2 / 1_000_000;
export const MAX_COMPLETION_TOKENS = 4096;

export interface DeepseekMessage {
  role: "user" | "assistant";
  content: string;
}

export interface CompletionInput {
  system: string;
  messages: DeepseekMessage[];
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface DeepseekClient {
  /**
   * Yields content deltas. Breaking out of the loop cancels the upstream request.
   * `onUsage` fires once if the provider reports token counts.
   */
  stream(input: CompletionInput, onUsage: (usage: TokenUsage) => void): AsyncGenerator<string>;
}

type FetchImpl = (url: string, init: RequestInit) => Promise<Response>;

export function deepseekRestUrl(accountId: string): string {
  return `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${DEEPSEEK_MODEL_ID}`;
}

export function deepseekFromBinding(ai: Ai): DeepseekClient {
  return {
    async *stream(input, onUsage) {
      const body = await ai.run(DEEPSEEK_MODEL_ID, completionInput(input) as Record<string, unknown>);
      if (!(body instanceof ReadableStream)) throw new Error("DeepSeek did not return a stream");
      yield* deltasFromSse(body as ReadableStream<Uint8Array>, onUsage);
    },
  };
}

export function deepseekFromEnv(env: {
  CLOUDFLARE_ACCOUNT_ID?: string;
  CLOUDFLARE_API_TOKEN?: string;
  CLOUDFLARE_AUTH_TOKEN?: string;
}): DeepseekClient {
  const accountId = env.CLOUDFLARE_ACCOUNT_ID?.trim() ?? "";
  const apiToken = (env.CLOUDFLARE_API_TOKEN || env.CLOUDFLARE_AUTH_TOKEN)?.trim() ?? "";
  if (!accountId || !apiToken) {
    return {
      async *stream() {
        throw new Error(
          "Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN. The local server calls DeepSeek on the Workers AI REST API.",
        );
      },
    };
  }
  return deepseekFromRest({ accountId, apiToken });
}

export function deepseekFromRest(options: {
  accountId: string;
  apiToken: string;
  fetchImpl?: FetchImpl;
}): DeepseekClient {
  const accountId = options.accountId.trim();
  const apiToken = options.apiToken.trim();
  if (!accountId || !apiToken) {
    throw new Error("CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required");
  }
  const fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));

  return {
    async *stream(input, onUsage) {
      const response = await fetchImpl(deepseekRestUrl(accountId), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(completionInput(input)),
      });
      if (!response.ok || !response.body) {
        const text = await response.text();
        let payload: unknown = null;
        try {
          payload = JSON.parse(text);
        } catch {}
        throw new Error(workersAiError(payload, response.status));
      }
      yield* deltasFromSse(response.body, onUsage);
    },
  };
}

/** Parses Workers AI server-sent events into content deltas. */
export async function* deltasFromSse(
  body: ReadableStream<Uint8Array>,
  onUsage: (usage: TokenUsage) => void,
): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const data = line.trim();
        if (!data.startsWith("data:")) continue;
        const payload = data.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        let chunk: StreamChunk;
        try {
          chunk = JSON.parse(payload);
        } catch {
          continue;
        }
        const usage = usageFromChunk(chunk);
        if (usage) onUsage(usage);
        const delta = chunk.choices?.[0]?.delta?.content ?? chunk.response;
        if (typeof delta === "string" && delta) yield delta;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

interface StreamChunk {
  response?: unknown;
  choices?: Array<{ delta?: { content?: unknown } }>;
  usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
}

function usageFromChunk(chunk: StreamChunk): TokenUsage | null {
  const input = chunk.usage?.prompt_tokens;
  const output = chunk.usage?.completion_tokens;
  if (typeof input !== "number" || typeof output !== "number") return null;
  return { inputTokens: input, outputTokens: output };
}

/** Strips a leading/trailing markdown fence line the model sometimes wraps SQL in. */
export function isFenceLine(line: string): boolean {
  return /^\s*```/.test(line);
}

function completionInput(input: CompletionInput): {
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  reasoning_effort: "none";
  temperature: number;
  max_completion_tokens: number;
  stream: true;
  stream_options: { include_usage: true };
} {
  return {
    messages: [{ role: "system", content: input.system }, ...input.messages],
    reasoning_effort: "none",
    temperature: 0,
    max_completion_tokens: MAX_COMPLETION_TOKENS,
    stream: true,
    stream_options: { include_usage: true },
  };
}

function workersAiError(payload: unknown, status: number): string {
  if (payload && typeof payload === "object" && "errors" in payload) {
    const errors = (payload as { errors?: unknown }).errors;
    if (Array.isArray(errors)) {
      const messages = errors
        .map((error) => {
          if (typeof error === "string" && error.trim()) return error.trim();
          if (
            error &&
            typeof error === "object" &&
            "message" in error &&
            typeof (error as { message: unknown }).message === "string"
          ) {
            return (error as { message: string }).message.trim();
          }
          return "";
        })
        .filter((message) => message.length > 0);
      if (messages.length > 0) return messages.join("; ");
    }
  }
  return `Workers AI request failed (${status})`;
}
