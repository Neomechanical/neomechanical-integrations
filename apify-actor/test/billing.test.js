import assert from "node:assert/strict";
import test from "node:test";
import { createMeter, eventsFor, freeLimitFor, IMAGE_EVENT, TEXT_EVENT } from "../src/billing.js";
import { runModeration } from "../src/run.js";

const okBody = { eventId: "e", decision: { status: "clean", severity: "none", confidence: 0.9, categories: {} }, creditsConsumed: 1 };
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A fake Actor.charge with a per-event allowance, like a buyer's maximum charge. */
const fakeCharging = (allowance) => {
  const left = { ...allowance };
  const charged = [];
  return {
    charged,
    remaining: async (eventName) => left[eventName] ?? 0,
    charge: async ({ eventName, idempotencyKey }) => {
      if (!left[eventName]) return { eventChargeLimitReached: true, chargedCount: 0 };
      left[eventName] -= 1;
      charged.push({ eventName, idempotencyKey });
      return { eventChargeLimitReached: left[eventName] === 0, chargedCount: 1 };
    }
  };
};
const go = (overrides) => {
  const rows = [];
  const outputs = [];
  const args = { input: { texts: ["a", "b", "c"], maxRetries: 0, maxConcurrency: 1 }, apiKey: "op", readPage: async () => [], pushData: async (r) => rows.push(r), state: {}, runId: "RUN", setOutput: async (o) => outputs.push(o), fetchImpl: async () => reply(200, okBody), ...overrides };
  return { rows, outputs, run: () => runModeration(args) };
};

test("events: one per text and one per image link", () => {
  assert.deepEqual(eventsFor({ text: "x" }), [TEXT_EVENT]);
  assert.deepEqual(eventsFor({ imageUrl: "https://a.b/c.png" }), [IMAGE_EVENT]);
  assert.deepEqual(eventsFor({ text: "x", imageUrl: "https://a.b/c.png" }), [TEXT_EVENT, IMAGE_EVENT]);
});

test("with a meter, every successful check is charged once with a stable key", async () => {
  const fake = fakeCharging({ [TEXT_EVENT]: 10, [IMAGE_EVENT]: 10 });
  const { rows, run } = go({ meter: createMeter(fake), input: { texts: ["a", "b"], imageUrls: ["https://x.io/1.png"], maxRetries: 0, maxConcurrency: 1 } });
  const result = await run();
  assert.equal(result.failRun, false);
  assert.equal(rows.length, 3);
  assert.deepEqual(fake.charged.map((c) => c.eventName), [TEXT_EVENT, TEXT_EVENT, IMAGE_EVENT]);
  assert.equal(fake.charged[0].idempotencyKey, `RUN:0:${TEXT_EVENT}`);
});

test("a failed check is not charged", async () => {
  const fake = fakeCharging({ [TEXT_EVENT]: 10 });
  const { run } = go({ meter: createMeter(fake), fetchImpl: async () => reply(400, { error: "bad" }) });
  const result = await run();
  assert.equal(result.failRun, true);
  assert.equal(fake.charged.length, 0);
});

test("an item with a bad image link is not charged", async () => {
  const fake = fakeCharging({ [IMAGE_EVENT]: 10 });
  const { run } = go({ meter: createMeter(fake), input: { imageUrls: ["ftp://x"], maxRetries: 0 } });
  await run();
  assert.equal(fake.charged.length, 0);
});

test("the run stops cleanly at the buyer's limit and says so in the message and the output", async () => {
  const fake = fakeCharging({ [TEXT_EVENT]: 2 });
  const sent = [];
  const { rows, outputs, run } = go({ meter: createMeter(fake), fetchImpl: async (_u, init) => (sent.push(init), reply(200, okBody)) });
  const result = await run();
  assert.equal(result.failRun, false);
  assert.equal(rows.length, 2);
  assert.equal(sent.length, 2, "nothing is checked beyond the limit");
  assert.equal(fake.charged.length, 2);
  assert.match(result.message, /Stopped at your maximum charge per run: 2 of 3 items/);
  assert.equal(outputs[0].stoppedAtChargeLimit, true);
  assert.equal(outputs[0].charged[TEXT_EVENT], 2);
});

test("parallel checks never go past the limit", async () => {
  const fake = fakeCharging({ [TEXT_EVENT]: 3 });
  const sent = [];
  const { run } = go({
    meter: createMeter(fake),
    input: { texts: Array.from({ length: 10 }, (_, i) => `t${i}`), maxRetries: 0, maxConcurrency: 5 },
    fetchImpl: async (_u, init) => (sent.push(init), reply(200, okBody))
  });
  await run();
  assert.equal(sent.length, 3);
  assert.equal(fake.charged.length, 3);
});

test("with no meter (own key) nothing is charged and the output says so", async () => {
  const { outputs, run } = go({});
  const result = await run();
  assert.equal(result.failRun, false);
  assert.equal(outputs[0].charged, null);
  assert.equal(outputs[0].stoppedAtChargeLimit, false);
});

const many = (n) => Array.from({ length: n }, (_, i) => `t${i}`);

test("free limit: not paying + our key stops after 25 checks and says how to lift it", async () => {
  const fake = fakeCharging({ [TEXT_EVENT]: 1000 });
  const sent = [];
  const { outputs, run } = go({
    meter: createMeter({ ...fake, freeLimit: freeLimitFor({ ownKey: false, userIsPaying: "0" }) }),
    input: { texts: many(40), maxRetries: 0, maxConcurrency: 5 },
    fetchImpl: async (_u, init) => (sent.push(init), reply(200, okBody))
  });
  const result = await run();
  assert.equal(sent.length, 25);
  assert.match(result.message, /free limit of 25 checks per run was reached/);
  assert.match(result.message, /neomechanical\.com\/pricing/);
  assert.equal(outputs[0].stoppedAtFreeLimit, true);
});

test("free limit: paying + our key is not capped at 25", async () => {
  const fake = fakeCharging({ [TEXT_EVENT]: 1000 });
  const { rows, run } = go({ meter: createMeter({ ...fake, freeLimit: freeLimitFor({ ownKey: false, userIsPaying: "1" }) }), input: { texts: many(40), maxRetries: 0, maxConcurrency: 5 } });
  await run();
  assert.equal(rows.length, 40);
});

test("free limit: an own key is never capped, whatever the plan", async () => {
  assert.equal(freeLimitFor({ ownKey: true, userIsPaying: undefined }), Infinity);
  const { rows, run } = go({ input: { texts: many(40), maxRetries: 0, maxConcurrency: 5 } });
  await run();
  assert.equal(rows.length, 40);
});
