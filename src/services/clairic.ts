/**
 * Direct Workers AI client for @cf/cloudflare/clairic.
 * The Worker uses the AI binding. The local Bun server uses the REST API.
 * Neither path goes through AI Gateway.
 */

export const CLAIRIC_MODEL_ID = "@cf/cloudflare/clairic";

export type ClairicTextField = {
  type: "text";
  instructions?: string;
};

export type ClairicNumberField = {
  type: "number";
  instructions?: string;
  decimals?: number;
  integer?: boolean;
  unit?: string;
};

export type ClairicListField = {
  type: "list";
  items: "text" | "number" | "date";
  instructions?: string;
};

export type ClairicField = ClairicTextField | ClairicNumberField | ClairicListField;

export type ClairicInput = {
  model: "clairic";
  state: string;
  fields: Record<string, ClairicField>;
  reference_date?: string;
};

export type ClairicResult = {
  model?: string;
  answers: Record<string, unknown>;
  truncated?: boolean;
  usage?: {
    state_tokens?: number;
    image_tokens?: number;
    schema_tokens?: number;
    input_tokens?: number;
    output_tokens?: number;
    passes?: number;
  };
};

export interface ClairicClient {
  run(input: ClairicInput): Promise<ClairicResult>;
}

type FetchImpl = (url: string, init: RequestInit) => Promise<Response>;

export function clairicRestUrl(accountId: string): string {
  return `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${CLAIRIC_MODEL_ID}`;
}

export function clairicFromBinding(ai: Ai): ClairicClient {
  return {
    async run(input) {
      const raw = await ai.run(
        CLAIRIC_MODEL_ID,
        input as unknown as Record<string, unknown>,
      );
      return parseClairicResponse(raw);
    },
  };
}

export function clairicFromEnv(env: {
  CLOUDFLARE_ACCOUNT_ID?: string;
  CLOUDFLARE_API_TOKEN?: string;
  CLOUDFLARE_AUTH_TOKEN?: string;
}): ClairicClient {
  const accountId = env.CLOUDFLARE_ACCOUNT_ID?.trim() ?? "";
  const apiToken = (env.CLOUDFLARE_API_TOKEN || env.CLOUDFLARE_AUTH_TOKEN)?.trim() ?? "";
  if (!accountId || !apiToken) {
    return {
      async run() {
        throw new Error(
          "Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN. The local server calls Clairic on the Workers AI REST API.",
        );
      },
    };
  }
  return clairicFromRest({ accountId, apiToken });
}

export function clairicFromRest(options: {
  accountId: string;
  apiToken: string;
  fetchImpl?: FetchImpl;
}): ClairicClient {
  const accountId = options.accountId.trim();
  const apiToken = options.apiToken.trim();
  if (!accountId || !apiToken) {
    throw new Error("CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required");
  }
  const fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));

  return {
    async run(input) {
      const response = await fetchImpl(clairicRestUrl(accountId), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(input),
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
      return parseClairicResponse(payload);
    },
  };
}

export function parseClairicResponse(payload: unknown): ClairicResult {
  const output = isApiEnvelope(payload) ? unwrapEnvelope(payload) : payload;
  if (!output || typeof output !== "object" || Array.isArray(output) || !("answers" in output)) {
    throw new Error("Clairic response did not include answers");
  }
  const answers = (output as { answers: unknown }).answers;
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
    throw new Error("Clairic response did not include answers");
  }
  return output as ClairicResult;
}

export function textFromAnswer(answer: unknown, state: string): string | null {
  if (!answer || typeof answer !== "object") return null;
  const record = answer as { type?: unknown; value?: unknown; span?: unknown };
  if (record.type !== "text" || typeof record.value !== "string" || record.value.length === 0) {
    return null;
  }

  const span = spanSlice(record.span, state);
  if (span !== null && span === record.value) return record.value;
  if (state.includes(record.value)) return record.value;
  return null;
}

export function listTextFromAnswer(answer: unknown, state: string): string[] {
  return textListFromAnswer(answer, state).filter((phrase): phrase is string => phrase !== null && phrase.length >= 2);
}

export function textListFromAnswer(answer: unknown, state: string): Array<string | null> {
  const values = listValues(answer);
  if (!values) return [];
  return values.map((value) => {
    if (typeof value !== "string") return null;
    const phrase = value.trim().replace(/\s+/g, " ");
    // Span offsets drift when the state contains emoji, so keep a value only
    // when that exact phrase occurs in the state. Keep the slot so later rows stay aligned.
    if (!phrase || !state.includes(phrase)) return null;
    return phrase;
  });
}

export function numberListFromAnswer(answer: unknown): Array<number | null> {
  const values = listValues(answer);
  if (!values) return [];
  return values.map((value) => (typeof value === "number" && Number.isFinite(value) ? value : null));
}

function listValues(answer: unknown): unknown[] | null {
  if (!answer || typeof answer !== "object") return null;
  const record = answer as { type?: unknown; value?: unknown };
  if (record.type !== "list" || !Array.isArray(record.value)) return null;
  return record.value;
}

export function numberFromAnswer(answer: unknown): number | null {
  if (!answer || typeof answer !== "object") return null;
  const record = answer as { type?: unknown; value?: unknown };
  if (record.type !== "number" || typeof record.value !== "number" || !Number.isFinite(record.value)) {
    return null;
  }
  return record.value;
}

function spanSlice(span: unknown, state: string): string | null {
  if (!Array.isArray(span) || span.length !== 2) return null;
  const start = span[0];
  const end = span[1];
  if (typeof start !== "number" || typeof end !== "number") return null;
  if (!Number.isInteger(start) || !Number.isInteger(end)) return null;
  if (start < 0 || end <= start || end > state.length) return null;
  return state.slice(start, end);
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
