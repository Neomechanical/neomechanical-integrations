import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runModeration } from "../src/run.js";

const okBody = { eventId: "e", decision: { status: "clean", severity: "none", confidence: 0.9, categories: {} }, creditsConsumed: 1 };
const reply = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const run = (overrides) => {
  const rows = [];
  const statuses = [];
  const args = { input: { apiKey: "k", texts: ["a", "b", "c"], maxRetries: 0 }, readPage: async () => [], pushData: async (row) => rows.push(row), state: {}, runId: "RUN", setStatus: async (s) => statuses.push(s), ...overrides };
  return { rows, statuses, args, go: () => runModeration(args) };
};

test("an API that is down fails the run and the status says how many failed", async () => {
  const { rows, statuses, go } = run({ fetchImpl: async () => reply(503, {}) });
  const result = await go();
  assert.equal(result.failRun, true);
  assert.match(result.message, /0 ok, 3 failed/);
  assert.match(statuses[0], /3 failed/);
  assert.equal(rows.length, 3);
});

test("some failures keep the run green but are counted in the status", async () => {
  const answers = [reply(200, okBody), reply(400, { error: "bad" }), reply(200, okBody)];
  const { go } = run({ fetchImpl: async () => answers.shift(), input: { apiKey: "k", texts: ["a", "b", "c"], maxRetries: 0, maxConcurrency: 1 } });
  const result = await go();
  assert.equal(result.failRun, false);
  assert.match(result.message, /2 ok, 1 failed/);
});

test("skipped dataset rows are reported", async () => {
  const { go } = run({
    input: { apiKey: "k", datasetId: "d", maxRetries: 0 },
    readPage: async () => [{ text: "x" }, { nothing: 1 }],
    fetchImpl: async () => reply(200, okBody)
  });
  assert.match((await go()).message, /1 ok, 0 failed, 1 skipped/);
});

test("a restart resumes: finished items are not sent or pushed again", async () => {
  const sent = [];
  const fetchImpl = async (_u, init) => {
    sent.push(init.headers["Idempotency-Key"]);
    return reply(200, okBody);
  };
  const state = { done: { 0: "ok", 1: "ok" } };
  const { rows, go } = run({ fetchImpl, state });
  const result = await go();
  assert.deepEqual(sent, ["RUN:2"]);
  assert.equal(rows.length, 1);
  assert.match(result.message, /3 ok, 0 failed/);
});

test("a refused key throws and never puts the key in the message", async () => {
  const { go } = run({ fetchImpl: async () => reply(401, { error: "A valid API key is required." }), input: { apiKey: "k-secret-123", texts: ["a"], maxRetries: 0 } });
  await assert.rejects(go(), (error) => !error.message.includes("k-secret-123") && /API key/.test(error.message));
});

test("the dataset input is a resource picker with READ permission", () => {
  const schema = JSON.parse(readFileSync(new URL("../.actor/input_schema.json", import.meta.url), "utf8"));
  const field = schema.properties.datasetId;
  assert.equal(field.editor, "resourcePicker");
  assert.equal(field.resourceType, "dataset");
  assert.deepEqual(field.resourcePermissions, ["READ"]);
});

test("package pins node for apify 4 and the SDK", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(pkg.engines.node, ">=22.15");
  assert.equal(pkg.dependencies.neomechanical, "0.2.0");
});

test("actor.json keeps memory small", () => {
  const actor = JSON.parse(readFileSync(new URL("../.actor/actor.json", import.meta.url), "utf8"));
  assert.equal(actor.minMemoryMbytes, 256);
  assert.equal(actor.maxMemoryMbytes, 256);
});
