/**
 * Direct Workers AI client for @cf/deepseek-ai/deepseek-v4.1-flash-1017.
 * The Worker uses the AI binding. The local server uses the REST API.
 * Neither path goes through AI Gateway.
 */

import { chatMessages, deltasFromSse, type CompletionInput, type ModelClient, type ModelPricing } from "./model.ts";

export const DEEPSEEK_MODEL_ID = "@cf/deepseek-ai/deepseek-v4.1-flash-1017";

// https://developers.cloudflare.com/workers-ai/models/deepseek-v4.1-flash-1017/
const PRICING: ModelPricing = {
  usdPerInputToken: 0.3 / 1_000_000,
  usdPerOutputToken: 1.2 / 1_000_000,
  maxCompletionTokens: 4096,
};

type FetchImpl = (url: string, init: RequestInit) => Promise<Response>;

export function deepseekRestUrl(accountId: string): string {
  return `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${DEEPSEEK_MODEL_ID}`;
}

export function deepseekFromBinding(ai: Ai): ModelClient {
  return {
    pricing: PRICING,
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
}): ModelClient {
  const accountId = env.CLOUDFLARE_ACCOUNT_ID?.trim() ?? "";
  const apiToken = (env.CLOUDFLARE_API_TOKEN || env.CLOUDFLARE_AUTH_TOKEN)?.trim() ?? "";
  if (!accountId || !apiToken) {
    return {
      pricing: PRICING,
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
}): ModelClient {
  const accountId = options.accountId.trim();
  const apiToken = options.apiToken.trim();
  if (!accountId || !apiToken) {
    throw new Error("CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required");
  }
  const fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));

  return {
    pricing: PRICING,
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

function completionInput(input: CompletionInput): {
  messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  reasoning_effort: "none";
  temperature: number;
  max_completion_tokens: number;
  stream: true;
  stream_options: { include_usage: true };
} {
  return {
    messages: chatMessages(input),
    reasoning_effort: "none",
    temperature: 0,
    max_completion_tokens: PRICING.maxCompletionTokens,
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
