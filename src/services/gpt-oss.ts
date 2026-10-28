/**
 * gpt-oss-120b through Vercel AI Gateway, pinned to Cerebras for throughput.
 * Without pinning, the gateway may route to much slower providers.
 */

import { chatMessages, deltasFromSse, type ModelClient, type ModelPricing } from "./model.ts";

export const GPT_OSS_MODEL_ID = "openai/gpt-oss-120b";
const GATEWAY_URL = "https://ai-gateway.vercel.sh/v1/chat/completions";
const PROVIDERS = ["cerebras", "groq"];

// https://vercel.com/ai-gateway/models/gpt-oss-120b (Cerebras rate, the highest of PROVIDERS)
const PRICING: ModelPricing = {
  usdPerInputToken: 0.35 / 1_000_000,
  usdPerOutputToken: 0.75 / 1_000_000,
  // Room for medium-effort reasoning before a full set of tables.
  maxCompletionTokens: 8192,
};

type FetchImpl = (url: string, init: RequestInit) => Promise<Response>;

export function gptOssFromGateway(options: { apiKey: string; fetchImpl?: FetchImpl }): ModelClient {
  const apiKey = options.apiKey.trim();
  const fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));

  return {
    pricing: PRICING,
    async *stream(input, onUsage) {
      const response = await fetchImpl(GATEWAY_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: GPT_OSS_MODEL_ID,
          messages: chatMessages(input),
          reasoning_effort: input.effort ?? "low",
          temperature: 0,
          max_tokens: PRICING.maxCompletionTokens,
          stream: true,
          stream_options: { include_usage: true },
          providerOptions: { gateway: { order: PROVIDERS, only: PROVIDERS } },
        }),
      });
      if (!response.ok || !response.body) {
        throw new Error(await gatewayError(response));
      }
      yield* deltasFromSse(response.body, onUsage);
    },
  };
}

async function gatewayError(response: Response): Promise<string> {
  const text = await response.text().catch(() => "");
  try {
    const message = (JSON.parse(text) as { error?: { message?: unknown } }).error?.message;
    if (typeof message === "string" && message.trim()) return message.trim();
  } catch {}
  return `AI Gateway request failed (${response.status})`;
}
