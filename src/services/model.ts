/**
 * Provider-neutral interface for the SQL-writing model.
 */

export interface ModelMessage {
  role: "user" | "assistant";
  content: string;
}

export interface CompletionInput {
  system: string;
  messages: ModelMessage[];
  /** How hard a reasoning model thinks first; design work earns more than a quick pick. Defaults to low. */
  effort?: "low" | "medium";
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface ModelPricing {
  usdPerInputToken: number;
  /** Includes reasoning tokens, which providers bill as output. */
  usdPerOutputToken: number;
  maxCompletionTokens: number;
}

export interface ModelClient {
  pricing: ModelPricing;
  /**
   * Yields content deltas. Breaking out of the loop cancels the upstream request.
   * `onUsage` fires once if the provider reports token counts.
   */
  stream(input: CompletionInput, onUsage: (usage: TokenUsage) => void): AsyncGenerator<string>;
}

export function chatMessages(input: CompletionInput): Array<{ role: "system" | "user" | "assistant"; content: string }> {
  return [{ role: "system", content: input.system }, ...input.messages];
}

/** Parses OpenAI-style chat completion server-sent events into content deltas. */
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

