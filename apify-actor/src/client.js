import { Neomechanical, NeomechanicalError } from "neomechanical";

export const DEFAULT_BASE_URL = "https://api.neomechanical.com";

/** A refusal that no retry fixes for the whole run: a missing, wrong or expired key, or no credits. */
export class RunStopError extends Error {
  constructor(message) {
    super(message);
    this.name = "RunStopError";
  }
}

/** Marks a stop caused by the buyer's maximum charge: a clean end, not an error. */
const LIMIT_STOP = new Error("charge limit reached");

/** The message shown for an item whose link is not a public http(s) link. */
export const BAD_LINK_MESSAGE = "The image link must start with http:// or https://, so the item was not checked.";

export const isHttpUrl = (value) => {
  if (typeof value !== "string" || !/^https?:\/\//iu.test(value.trim())) return false;
  try {
    return new URL(value.trim()).hostname !== "";
  } catch {
    return false;
  }
};

/** The body POST /v1/events takes in sync mode for one item. */
export function buildEventBody(item, { externalId, persistence }) {
  const content = { text: item.text ?? "" };
  if (item.imageUrl) content.attachments = [{ kind: "image", url: item.imageUrl }];
  return {
    mode: "sync",
    event: {
      source: "apify-actor",
      adapter: "apify-actor",
      eventType: "message",
      externalId,
      actor: { externalId },
      context: { scopeId: "apify-run", channelId: "apify-run" },
      content
    },
    options: { persistence }
  };
}

/** One SDK client for a run. The SDK retries a 429 that has Retry-After, a 5xx and a timeout with the same Idempotency-Key. */
export function createModerator({ apiKey, baseUrl = DEFAULT_BASE_URL, fetchImpl, maxRetries = 3, timeoutMs = 60_000 }) {
  return new Neomechanical({ apiKey, baseUrl, maxRetries, timeoutMs, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
}

/** The SDK's error as the Actor shows it: a stop for the whole run, or a message for one row. */
function translateError(error) {
  if (!(error instanceof NeomechanicalError)) return error;
  if (error.status === 401 || error.status === 403) {
    return new RunStopError(`The API refused the key (${error.message}). Check the API key in the input.`);
  }
  if (error.status === 402 || error.code === "insufficient_credits") {
    return new RunStopError("The workspace is out of credits. See https://neomechanical.com/pricing.");
  }
  if (isInProgress(error)) return new Error(STILL_RUNNING_MESSAGE);
  return new Error(error.message);
}

/** The message for an item whose first request the API still shows as running after every wait. */
export const STILL_RUNNING_MESSAGE =
  "The API still shows this check as running, so it may still have been counted. The item was not checked again; run it again later to see its result.";

/** Waits in ms between tries when the API says the first request with this key is still running. */
export const IN_PROGRESS_WAITS_MS = [5_000, 15_000, 30_000];
const IN_PROGRESS_MAX_WAIT_MS = 60_000;

const isInProgress = (error) => error instanceof NeomechanicalError && error.status === 409 && error.code === "idempotency_key_in_progress";

const waitFor = (error, fallbackMs) => {
  const seconds = Number(String(error.retryAfter ?? "").trim());
  return error.retryAfter && Number.isFinite(seconds) && seconds >= 0 ? Math.min(IN_PROGRESS_MAX_WAIT_MS, seconds * 1000) : fallbackMs;
};

/**
 * Checks one item and returns the API's parsed answer, or throws RunStopError / Error. `idempotencyKey` should
 * be the same for the same item on every attempt, restarts included, so the item is processed and billed once.
 */
export async function moderateItem(item, { client, idempotencyKey, persistence = "store_metadata_only", inProgressWaitsMs = IN_PROGRESS_WAITS_MS, ...clientOptions }) {
  const moderator = client ?? createModerator(clientOptions);
  const { event, options, mode } = buildEventBody(item, { externalId: idempotencyKey ?? "apify-item", persistence });
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await moderator.events.create({ mode, event, options }, idempotencyKey ? { idempotencyKey } : {});
    } catch (error) {
      // "Still running" (409): the first request may be slow, not lost. Wait longer, then ask again with the same key.
      if (!idempotencyKey || !isInProgress(error) || attempt >= inProgressWaitsMs.length) throw translateError(error);
      await new Promise((resolve) => setTimeout(resolve, waitFor(error, inProgressWaitsMs[attempt])));
    }
  }
}

/** One dataset row from one item and the API's answer. */
export function toRow(item, answer, durationMs) {
  const decision = answer?.decision ?? {};
  return {
    text: item.text ?? null,
    imageUrl: item.imageUrl ?? null,
    status: decision.status ?? null,
    severity: decision.severity ?? null,
    confidence: decision.confidence ?? null,
    categories: decision.categories ?? null,
    rationale: decision.rationale ?? null,
    creditsConsumed: answer?.creditsConsumed ?? null,
    eventId: answer?.eventId ?? null,
    durationMs,
    error: null
  };
}

export function errorRow(item, error, durationMs) {
  return { text: item.text ?? null, imageUrl: item.imageUrl ?? null, status: null, severity: null, confidence: null, categories: null, rationale: null, creditsConsumed: null, eventId: null, durationMs, error: error.message };
}

/**
 * Runs the items with at most `concurrency` calls at once and hands each row to `onRow(row, index)` in completion
 * order. `skip(index)` leaves out an item an earlier attempt of this run finished. An item with a bad link gets an
 * error row and no API call. A RunStopError stops starting new items and is thrown after the running ones finish.
 * With a `meter` (pay per event), an item is reserved before it is checked and charged after a successful check;
 * when the buyer's charge limit leaves no room, no new item starts.
 */
export async function processItems(items, { concurrency = 5, onRow, skip = () => false, idempotencyPrefix = "apify", meter = null, ...options }) {
  const client = options.client ?? createModerator(options);
  let next = 0;
  let stop = null;
  async function worker() {
    while (!stop && next < items.length) {
      const index = next;
      next += 1;
      if (skip(index)) continue;
      const item = items[index];
      const started = Date.now();
      if (item.invalid) {
        await onRow(errorRow(item, new Error(item.invalid), 0), index);
        continue;
      }
      if (meter && !(await meter.reserve(item))) {
        stop = stop ?? LIMIT_STOP;
        return;
      }
      let reserved = Boolean(meter);
      try {
        const answer = await moderateItem(item, { ...options, client, idempotencyKey: `${idempotencyPrefix}:${index}` });
        const row = toRow(item, answer, Date.now() - started);
        if (meter) {
          await meter.commit(item, `${idempotencyPrefix}:${index}`);
          reserved = false;
        }
        await onRow(row, index);
      } catch (error) {
        if (reserved) meter.release(item);
        if (error instanceof RunStopError) {
          stop = error;
          return;
        }
        await onRow(errorRow(item, error, Date.now() - started), index);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, items.length || 1)) }, worker));
  if (stop && stop !== LIMIT_STOP) throw stop;
  return { limitReached: stop === LIMIT_STOP || Boolean(meter?.limitReached) };
}

const PAGE_SIZE = 500;

/**
 * The items from the input: texts, image links and the rows of a dataset. `readPage(datasetId, { offset, limit, fields })`
 * returns one page of rows; only the text and image fields are asked for. Returns `{ items, skipped }`: `skipped`
 * counts dataset rows with neither text nor an image link, and text and link entries that were blank.
 */
export async function collectItems(input, readPage) {
  const items = [];
  let skipped = 0;
  const addImage = (item, imageUrl) => {
    if (!isHttpUrl(imageUrl)) item.invalid = BAD_LINK_MESSAGE;
    item.imageUrl = imageUrl.trim();
    return item;
  };
  for (const text of input.texts ?? []) {
    if (typeof text === "string" && text.trim()) items.push({ text });
    else skipped += 1;
  }
  for (const imageUrl of input.imageUrls ?? []) {
    if (typeof imageUrl === "string" && imageUrl.trim()) items.push(addImage({}, imageUrl));
    else skipped += 1;
  }
  if (input.datasetId) {
    const textField = input.datasetTextField || "text";
    const imageField = input.datasetImageField || null;
    const fields = imageField ? [textField, imageField] : [textField];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const page = await readPage(input.datasetId, { offset, limit: PAGE_SIZE, fields });
      for (const row of page) {
        const text = typeof row?.[textField] === "string" ? row[textField] : "";
        const imageUrl = imageField && typeof row?.[imageField] === "string" ? row[imageField] : "";
        if (!text.trim() && !imageUrl.trim()) {
          skipped += 1;
          continue;
        }
        const item = text.trim() ? { text } : {};
        items.push(imageUrl.trim() ? addImage(item, imageUrl) : item);
      }
      if (page.length < PAGE_SIZE) break;
    }
  }
  return { items, skipped };
}
