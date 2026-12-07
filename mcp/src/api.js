import crypto from "node:crypto";

export const DEFAULT_BASE_URL = "https://api.neomechanical.com";
export const SUPPORTED_ATTRIBUTES = ["TOXICITY", "IDENTITY_ATTACK", "INSULT", "THREAT", "SEXUALLY_EXPLICIT"];

/** An error whose message is safe to show the model and the user: it never holds the key or the content. */
export class ApiError extends Error {
  constructor(message) {
    super(message);
    this.name = "ApiError";
  }
}

export const isHttpUrl = (value) => {
  if (typeof value !== "string" || !/^https?:\/\//iu.test(value.trim())) return false;
  try {
    return new URL(value.trim()).hostname !== "";
  } catch {
    return false;
  }
};

/** The deadline for one tool call, retries included. MCP clients give up at 60 s, so the server answers first. */
export const DEFAULT_TIMEOUT_MS = 28_000;
const RETRY_AFTER_MAX_MS = 10_000;

/** Waits `ms`, or less when `signal` aborts (then it resolves at once and the caller checks the signal). */
const sleep = (ms, signal) =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });

function retryAfterMs(headers, fallback) {
  const seconds = Number(headers?.get?.("retry-after"));
  return Number.isFinite(seconds) && seconds >= 0 ? Math.min(seconds * 1000, RETRY_AFTER_MAX_MS) : fallback;
}

export function createClient({ apiKey, baseUrl = DEFAULT_BASE_URL, fetchImpl = fetch, maxRetries = 2, backoffMs = 500, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const root = String(baseUrl).trim().replace(/\/+$/u, "");
  if (!isHttpUrl(root)) throw new ApiError("NEOMECHANICAL_API_BASE_URL must start with http:// or https://.");

  /**
   * One API call. With an idempotency key (`idempotent`) a retry is safe, so a 429, a 5xx, a network error and a 409
   * that says the first request is still running are retried with the same key: the check is processed and billed once.
   * Without one, only a 429 is retried, because the API refuses it before it scans or bills anything.
   */
  async function call(path, body, { idempotent, signal: callerSignal }) {
    if (!apiKey) throw new ApiError("NEOMECHANICAL_API_KEY is not set. Create a key at https://neomechanical.com and put it in the server's environment.");
    const key = crypto.randomUUID();
    const headers = { authorization: `Bearer ${apiKey}`, "content-type": "application/json" };
    if (idempotent) headers["idempotency-key"] = key;
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout;
    const stopped = () => new ApiError(timeout.aborted ? `The API did not answer within ${Math.round(timeoutMs / 1000)} seconds.` : "The check was cancelled.");
    let last = new ApiError("The request failed.");
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      let response;
      try {
        response = await fetchImpl(`${root}${path}`, { method: "POST", headers, body: JSON.stringify(body(key)), signal });
      } catch (error) {
        if (signal.aborted) throw stopped();
        last = new ApiError(`Network error: ${error?.name || "Error"}.`);
        if (!idempotent || attempt === maxRetries) break;
        await sleep(backoffMs * 2 ** attempt, signal);
        if (signal.aborted) throw stopped();
        continue;
      }
      let payload = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }
      if (response.ok) return payload;
      // Our event route answers `{ error: "text", code }`; the comment route answers `{ error: { code, message } }`.
      const detail = typeof payload?.error === "string" ? payload.error : payload?.error?.message || `HTTP ${response.status}`;
      if (response.status === 401 || response.status === 403) throw new ApiError(`The API refused the key: ${detail}`);
      const outOfCredits = response.status === 402 || payload?.code === "insufficient_credits" || (response.status === 429 && /out of credits/iu.test(detail));
      if (outOfCredits) throw new ApiError("The workspace is out of credits. See https://neomechanical.com/pricing.");
      last = new ApiError(`The API answered ${response.status}: ${detail}`);
      const inProgress = response.status === 409 && payload?.code === "idempotency_key_in_progress";
      const retryable = response.status === 429 || (idempotent && (inProgress || (response.status >= 500 && response.status <= 599)));
      if (!retryable || attempt === maxRetries) break;
      await sleep(retryAfterMs(response.headers, inProgress ? 1000 : backoffMs * 2 ** attempt), signal);
      if (signal.aborted) throw stopped();
    }
    throw last;
  }

  function eventBody(content, externalId) {
    return {
      mode: "sync",
      event: {
        source: "mcp-server",
        adapter: "mcp-server",
        eventType: "message",
        externalId,
        actor: { externalId },
        context: { scopeId: "mcp", channelId: "mcp" },
        content
      },
      options: { persistence: "store_metadata_only" }
    };
  }

  const summary = (answer) => ({
    status: answer?.decision?.status ?? null,
    severity: answer?.decision?.severity ?? null,
    confidence: answer?.decision?.confidence ?? null,
    categories: answer?.decision?.categories ?? null,
    rationale: answer?.decision?.rationale ?? null,
    creditsConsumed: answer?.creditsConsumed ?? null,
    eventId: answer?.eventId ?? null
  });

  return {
    async moderateText(text, { signal } = {}) {
      return summary(await call("/v1/events", (key) => eventBody({ text }, key), { idempotent: true, signal }));
    },
    async moderateImage(imageUrl, text = "", { signal } = {}) {
      if (!isHttpUrl(imageUrl)) throw new ApiError("The image link must start with http:// or https://.");
      return summary(await call("/v1/events", (key) => eventBody({ text, attachments: [{ kind: "image", url: imageUrl.trim() }] }, key), { idempotent: true, signal }));
    },
    async analyzeComment(text, attributes = ["TOXICITY"], { signal } = {}) {
      const requestedAttributes = Object.fromEntries(attributes.map((name) => [name, {}]));
      return call("/v1alpha1/comments:analyze", () => ({ comment: { text }, requestedAttributes }), { idempotent: false, signal });
    }
  };
}
