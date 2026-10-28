/**
 * Direct Workers AI client for @cf/deepseek-ai/deepseek-v4.1-flash-1017.
 * The Worker uses the AI binding. The local server uses the REST API.
 * Neither path goes through AI Gateway.
 */

export const DEEPSEEK_MODEL_ID = "@cf/deepseek-ai/deepseek-v4.1-flash-1017";

export interface DeepseekMessage {
  role: "user";
  content: string;
}

export interface DeepseekClient {
  complete(input: { system: string; messages: DeepseekMessage[] }): Promise<string>;
}

type FetchImpl = (url: string, init: RequestInit) => Promise<Response>;

export function deepseekRestUrl(accountId: string): string {
  return `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${DEEPSEEK_MODEL_ID}`;
}

export function deepseekFromBinding(ai: Ai): DeepseekClient {
  return {
    async complete(input) {
      const raw = await ai.run(DEEPSEEK_MODEL_ID, completionInput(input) as Record<string, unknown>);
      return textFromDeepseekResponse(raw);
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
      async complete() {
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
    async complete(input) {
      const response = await fetchImpl(deepseekRestUrl(accountId), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(completionInput(input)),
      });
      const text = await response.text();
      let payload: unknown = null;
      if (text) {
        try {
          payload = JSON.parse(text);
        } catch {
          throw new Error(workersAiError(null, response.status));
        }
      }
      if (!response.ok) throw new Error(workersAiError(payload, response.status));
      return textFromDeepseekResponse(payload);
    },
  };
}

export function textFromDeepseekResponse(payload: unknown): string {
  const output = isApiEnvelope(payload) ? unwrapEnvelope(payload) : payload;
  if (!output || typeof output !== "object" || Array.isArray(output)) {
    throw new Error("DeepSeek response did not include an answer");
  }
  const choices = (output as { choices?: unknown }).choices;
  const first = Array.isArray(choices) ? choices[0] : undefined;
  const content =
    first && typeof first === "object"
      ? (first as { message?: { content?: unknown } }).message?.content
      : undefined;
  if (typeof content !== "string") throw new Error("DeepSeek response did not include an answer");
  const text = sqlFromModelText(content);
  if (!text) throw new Error("DeepSeek response did not include an answer");
  return text;
}

export function sqlFromModelText(content: string): string {
  const trimmed = content.trim();
  const whole = trimmed.match(/^```[a-z]*\s*([\s\S]*?)\s*```$/i);
  if (whole?.[1]) return whole[1].trim();
  const inner = trimmed.match(/```[a-z]*\s*([\s\S]*?)```/i);
  if (inner?.[1]) return inner[1].trim();
  return trimmed;
}

function completionInput(input: { system: string; messages: DeepseekMessage[] }): {
  messages: Array<{ role: "system" | "user"; content: string }>;
  reasoning_effort: "none";
  temperature: number;
  max_completion_tokens: number;
} {
  return {
    messages: [{ role: "system", content: input.system }, ...input.messages],
    reasoning_effort: "none",
    temperature: 0,
    max_completion_tokens: 8192,
  };
}

function isApiEnvelope(payload: unknown): payload is { success: boolean; result?: unknown; errors?: unknown } {
  return Boolean(
    payload &&
      typeof payload === "object" &&
      "success" in payload &&
      typeof (payload as { success: unknown }).success === "boolean" &&
      "result" in payload,
  );
}

function unwrapEnvelope(payload: { success: boolean; result?: unknown; errors?: unknown }): unknown {
  if (!payload.success) throw new Error(workersAiError(payload, 400));
  return payload.result;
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
            const message = (error as { message: string }).message.trim();
            return message.length > 0 ? message : "";
          }
          return "";
        })
        .filter((message) => message.length > 0);
      if (messages.length > 0) return messages.join("; ");
    }
  }
  return `Workers AI request failed (${status})`;
}
