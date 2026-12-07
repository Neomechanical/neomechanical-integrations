import assert from "node:assert/strict";
import test from "node:test";
import { buildEventBody, collectItems, moderateItem, processItems, RunStopError, STILL_RUNNING_MESSAGE } from "../src/client.js";

const okBody = { eventId: "evt_1", decision: { status: "blocked", severity: "critical", confidence: 0.9, categories: { scam: 0.9 }, rationale: ["scam wording"] }, creditsConsumed: 1 };
const reply = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const base = { apiKey: "secret-key", maxRetries: 3 };

test("sends the event body and headers the API takes", async () => {
  let call;
  const fetchImpl = async (url, init) => {
    call = { url, init };
    return reply(200, okBody);
  };
  await moderateItem({ text: "hi", imageUrl: "https://x.test/a.png" }, { ...base, fetchImpl, idempotencyKey: "run1:0" });
  assert.equal(call.url, "https://api.neomechanical.com/v1/events");
  assert.equal(call.init.headers.Authorization, "Bearer secret-key");
  assert.equal(call.init.headers["Idempotency-Key"], "run1:0");
  const body = JSON.parse(call.init.body);
  assert.equal(body.mode, "sync");
  assert.equal(body.event.eventType, "message");
  assert.deepEqual(body.event.content.attachments, [{ kind: "image", url: "https://x.test/a.png" }]);
  assert.equal(body.options.persistence, "store_metadata_only");
});

test("text only items send no attachments", () => {
  const body = buildEventBody({ text: "hi" }, { externalId: "a", persistence: "no_store" });
  assert.equal(body.event.content.attachments, undefined);
  assert.equal(body.options.persistence, "no_store");
});

test("retries 429 and 5xx with the same idempotency key, then succeeds", async () => {
  const keys = [];
  const answers = [reply(429, { error: "slow" }, { "retry-after": "0" }), reply(503, {}), reply(200, okBody)];
  const fetchImpl = async (_url, init) => {
    keys.push(init.headers["Idempotency-Key"]);
    return answers.shift();
  };
  const result = await moderateItem({ text: "x" }, { ...base, fetchImpl, idempotencyKey: "r:1" });
  assert.equal(result.eventId, "evt_1");
  assert.deepEqual(keys, ["r:1", "r:1", "r:1"]);
});

test("the key is the run id and item index, so a restart repeats it", async () => {
  const keys = [];
  const fetchImpl = async (_url, init) => {
    keys.push(init.headers["Idempotency-Key"]);
    return reply(200, okBody);
  };
  const items = [{ text: "a" }, { text: "b" }];
  await processItems(items, { ...base, fetchImpl, concurrency: 1, idempotencyPrefix: "RUN9", onRow: () => {} });
  await processItems(items, { ...base, fetchImpl, concurrency: 1, idempotencyPrefix: "RUN9", onRow: () => {} });
  assert.deepEqual(keys, ["RUN9:0", "RUN9:1", "RUN9:0", "RUN9:1"]);
});

test("gives up after maxRetries", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return reply(500, {});
  };
  await assert.rejects(moderateItem({ text: "x" }, { ...base, fetchImpl, maxRetries: 1, idempotencyKey: "k" }), /500/);
  assert.equal(calls, 2);
});

test("a refused key stops the run with a clear message that omits the key", async () => {
  const fetchImpl = async () => reply(401, { error: "invalid" });
  await assert.rejects(moderateItem({ text: "x" }, { ...base, fetchImpl, idempotencyKey: "k" }), (error) => error instanceof RunStopError && /API key/.test(error.message) && !error.message.includes("secret-key"));
});

test("no credits stops the run", async () => {
  const fetchImpl = async () => reply(402, { code: "insufficient_credits", error: "no credits" });
  await assert.rejects(moderateItem({ text: "x" }, { ...base, fetchImpl, idempotencyKey: "k" }), RunStopError);
});

test("processItems keeps concurrency bounded and records a row per item, with the rationale", async () => {
  let running = 0;
  let peak = 0;
  const fetchImpl = async () => {
    running += 1;
    peak = Math.max(peak, running);
    await new Promise((resolve) => setTimeout(resolve, 5));
    running -= 1;
    return reply(200, okBody);
  };
  const rows = [];
  const items = Array.from({ length: 10 }, (_, i) => ({ text: `t${i}` }));
  await processItems(items, { ...base, fetchImpl, concurrency: 3, onRow: (row) => rows.push(row) });
  assert.equal(rows.length, 10);
  assert.ok(peak <= 3);
  assert.equal(rows[0].status, "blocked");
  assert.deepEqual(rows[0].categories, { scam: 0.9 });
  assert.deepEqual(rows[0].rationale, ["scam wording"]);
  assert.equal(typeof rows[0].durationMs, "number");
});

test("a bad request becomes an error row and the run goes on", async () => {
  const answers = [reply(400, { error: "bad" }), reply(200, okBody)];
  const rows = [];
  await processItems([{ text: "a" }, { text: "b" }], { ...base, fetchImpl: async () => answers.shift(), concurrency: 1, onRow: (row) => rows.push(row) });
  assert.equal(rows[0].error, "bad");
  assert.equal(rows[1].status, "blocked");
});

test("an image link that is not http(s) gets an error row and no API call", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return reply(200, okBody);
  };
  const { items } = await collectItems({ imageUrls: ["ftp://x.test/a.png", "not a url", "https://x.test/ok.png"] }, async () => []);
  const rows = [];
  await processItems(items, { ...base, fetchImpl, concurrency: 1, onRow: (row) => rows.push(row) });
  assert.equal(calls, 1);
  assert.match(rows[0].error, /http:\/\/ or https:\/\//);
  assert.match(rows[1].error, /http:\/\/ or https:\/\//);
  assert.equal(rows[2].error, null);
});

test("collectItems reads texts, images and dataset pages, asks only for the two fields, and counts skipped rows", async () => {
  const asked = [];
  const pages = [Array.from({ length: 500 }, (_, i) => ({ body: `row ${i}` })), [{ body: "hello", pic: "https://x.test/p.png" }, { other: 1 }]];
  const { items, skipped } = await collectItems(
    { texts: ["a", " "], imageUrls: ["https://x.test/i.png"], datasetId: "d", datasetTextField: "body", datasetImageField: "pic" },
    async (id, page) => {
      asked.push({ id, ...page });
      return pages[page.offset / 500];
    }
  );
  assert.deepEqual(asked.map((a) => a.offset), [0, 500]);
  assert.deepEqual(asked[0].fields, ["body", "pic"]);
  assert.equal(items.length, 1 + 1 + 501);
  assert.deepEqual(items[502], { text: "hello", imageUrl: "https://x.test/p.png" });
  assert.equal(skipped, 2);
});

const stillRunning = (headers = {}) => reply(409, { error: "still running", code: "idempotency_key_in_progress" }, headers);

test("a still-running 409 waits longer, keeps the same key, and then succeeds", async () => {
  const keys = [];
  const answers = [stillRunning(), stillRunning(), reply(200, okBody)];
  const fetchImpl = async (_url, init) => {
    keys.push(init.headers["Idempotency-Key"]);
    return answers.shift();
  };
  const result = await moderateItem({ text: "x" }, { ...base, maxRetries: 0, fetchImpl, idempotencyKey: "r:7", inProgressWaitsMs: [1, 1, 1] });
  assert.equal(result.eventId, "evt_1");
  assert.deepEqual(keys, ["r:7", "r:7", "r:7"]);
});

test("a still-running 409 that never ends says the check may have been counted", async () => {
  let calls = 0;
  const keys = new Set();
  const fetchImpl = async (_url, init) => {
    calls += 1;
    keys.add(init.headers["Idempotency-Key"]);
    return stillRunning({ "retry-after": "0" });
  };
  const rows = [];
  await processItems([{ text: "x" }], { ...base, maxRetries: 0, fetchImpl, concurrency: 1, inProgressWaitsMs: [1, 1, 1], onRow: (row) => rows.push(row) });
  assert.equal(calls, 4);
  assert.deepEqual([...keys], ["apify:0"]);
  assert.equal(rows[0].error, STILL_RUNNING_MESSAGE);
  assert.match(rows[0].error, /may still have been counted/);
});
