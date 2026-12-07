import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/server.js";

const reply = (status, body, headers = {}) => ({ ok: status >= 200 && status < 300, status, headers: new Headers(headers), json: async () => body });
const eventAnswer = { eventId: "evt_1", decision: { status: "review", severity: "low", confidence: 0.4, categories: { spam: 0.4 }, rationale: ["x"] }, creditsConsumed: 1 };

async function connect(options) {
  const server = createServer(options);
  const client = new Client({ name: "test", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}
const text = (result) => result.content[0].text;

test("lists the three tools", async () => {
  const client = await connect({ apiKey: "k", fetchImpl: async () => reply(200, {}) });
  const names = (await client.listTools()).tools.map((tool) => tool.name).sort();
  assert.deepEqual(names, ["analyze_comment", "moderate_image", "moderate_text"]);
});

test("moderate_text posts an event and returns the decision", async () => {
  let call;
  const fetchImpl = async (url, init) => {
    call = { url, init };
    return reply(200, eventAnswer);
  };
  const client = await connect({ apiKey: "k", fetchImpl });
  const result = await client.callTool({ name: "moderate_text", arguments: { text: "hello" } });
  assert.equal(call.url, "https://api.neomechanical.com/v1/events");
  assert.equal(call.init.headers.authorization, "Bearer k");
  assert.ok(call.init.headers["idempotency-key"]);
  assert.equal(JSON.parse(call.init.body).event.content.text, "hello");
  const out = JSON.parse(text(result));
  assert.equal(out.status, "review");
  assert.deepEqual(out.categories, { spam: 0.4 });
});

test("moderate_image sends an image attachment", async () => {
  let body;
  const fetchImpl = async (_u, init) => {
    body = JSON.parse(init.body);
    return reply(200, eventAnswer);
  };
  const client = await connect({ apiKey: "k", fetchImpl });
  await client.callTool({ name: "moderate_image", arguments: { imageUrl: "https://x.test/a.png" } });
  assert.deepEqual(body.event.content.attachments, [{ kind: "image", url: "https://x.test/a.png" }]);
});

test("analyze_comment calls the Perspective-compatible route", async () => {
  let call;
  const scores = { attributeScores: { TOXICITY: { summaryScore: { value: 0.9, type: "PROBABILITY" } } } };
  const fetchImpl = async (url, init) => {
    call = { url, body: JSON.parse(init.body) };
    return reply(200, scores);
  };
  const client = await connect({ apiKey: "k", fetchImpl });
  const result = await client.callTool({ name: "analyze_comment", arguments: { text: "you are an idiot", attributes: ["TOXICITY", "INSULT"] } });
  assert.equal(call.url, "https://api.neomechanical.com/v1alpha1/comments:analyze");
  assert.deepEqual(call.body, { comment: { text: "you are an idiot" }, requestedAttributes: { TOXICITY: {}, INSULT: {} } });
  assert.equal(JSON.parse(text(result)).attributeScores.TOXICITY.summaryScore.value, 0.9);
});

test("a missing key is a clear tool error", async () => {
  const saved = process.env.NEOMECHANICAL_API_KEY;
  delete process.env.NEOMECHANICAL_API_KEY;
  const client = await connect({ fetchImpl: async () => reply(200, {}) });
  const result = await client.callTool({ name: "moderate_text", arguments: { text: "x" } });
  if (saved !== undefined) process.env.NEOMECHANICAL_API_KEY = saved;
  assert.equal(result.isError, true);
  assert.match(text(result), /NEOMECHANICAL_API_KEY is not set/);
});

test("a refused key and retries on 429", async () => {
  const refused = await connect({ apiKey: "secret", fetchImpl: async () => reply(401, { error: "invalid" }) });
  const bad = await refused.callTool({ name: "moderate_text", arguments: { text: "x" } });
  assert.equal(bad.isError, true);
  assert.ok(!text(bad).includes("secret"));

  const answers = [reply(429, {}, { "retry-after": "0" }), reply(200, eventAnswer)];
  const retried = await connect({ apiKey: "k", fetchImpl: async () => answers.shift() });
  const good = await retried.callTool({ name: "moderate_text", arguments: { text: "x" } });
  assert.equal(JSON.parse(text(good)).status, "review");
});

const call = (client, name, args) => client.callTool({ name, arguments: args });
const fast = { apiKey: "k", backoffMs: 1 };

test("moderate_text retries a 5xx with the same idempotency key, billed once", async () => {
  const keys = [];
  const answers = [reply(503, {}), reply(200, eventAnswer)];
  const client = await connect({ ...fast, fetchImpl: async (_u, init) => {
    keys.push(init.headers["idempotency-key"]);
    return answers.shift();
  } });
  const out = JSON.parse(text(await call(client, "moderate_text", { text: "x" })));
  assert.equal(out.status, "review");
  assert.equal(keys.length, 2);
  assert.equal(keys[0], keys[1]);
});

test("analyze_comment never repeats after a 5xx or a network error (it may already be billed)", async () => {
  let calls = 0;
  const failing = await connect({ ...fast, fetchImpl: async () => {
    calls += 1;
    return reply(503, { error: { message: "down" } });
  } });
  assert.equal((await call(failing, "analyze_comment", { text: "x" })).isError, true);
  assert.equal(calls, 1);
  let netCalls = 0;
  const broken = await connect({ ...fast, fetchImpl: async () => { netCalls += 1; throw new TypeError("fetch failed"); } });
  assert.equal((await call(broken, "analyze_comment", { text: "x" })).isError, true);
  assert.equal(netCalls, 1);
});

test("analyze_comment retries a 429 rate limit but not an out of credits 429", async () => {
  const answers = [reply(429, { error: { code: 429, message: "Rate limit reached. Retry in 0 seconds." } }, { "retry-after": "0" }), reply(200, { attributeScores: {} })];
  const retried = await connect({ ...fast, fetchImpl: async () => answers.shift() });
  assert.equal((await call(retried, "analyze_comment", { text: "x" })).isError, undefined);
  let calls = 0;
  const credits = await connect({ ...fast, fetchImpl: async () => {
    calls += 1;
    return reply(429, { error: { code: 429, message: "Your workspace is out of credits. Add credits at x." } });
  } });
  const result = await call(credits, "analyze_comment", { text: "x" });
  assert.match(text(result), /out of credits/);
  assert.equal(calls, 1);
});

test("an idempotency_key_in_progress 409 is retried after Retry-After", async () => {
  const keys = [];
  const answers = [reply(409, { error: "in progress", code: "idempotency_key_in_progress" }, { "retry-after": "0" }), reply(200, eventAnswer)];
  const client = await connect({ ...fast, fetchImpl: async (_u, init) => {
    keys.push(init.headers["idempotency-key"]);
    return answers.shift();
  } });
  const out = JSON.parse(text(await call(client, "moderate_text", { text: "x" })));
  assert.equal(out.status, "review");
  assert.equal(keys[0], keys[1]);
});

test("a hung API is cut off by the deadline and the request's signal reaches fetch", async () => {
  let seen;
  const fetchImpl = (_u, init) => new Promise((_resolve, reject) => {
    seen = init.signal;
    init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
  });
  const client = await connect({ ...fast, timeoutMs: 50, fetchImpl });
  const started = Date.now();
  const result = await call(client, "moderate_text", { text: "x" });
  assert.equal(result.isError, true);
  assert.match(text(result), /did not answer/);
  assert.ok(Date.now() - started < 2000);
  assert.ok(seen instanceof AbortSignal);
});

test("the default deadline is under the 60 s an MCP client waits", async () => {
  const { DEFAULT_TIMEOUT_MS } = await import("../src/api.js");
  assert.ok(DEFAULT_TIMEOUT_MS >= 25_000 && DEFAULT_TIMEOUT_MS <= 30_000);
});

test("NEOMECHANICAL_API_BASE_URL is the base of every call", async () => {
  let url;
  const saved = process.env.NEOMECHANICAL_API_BASE_URL;
  process.env.NEOMECHANICAL_API_BASE_URL = "http://127.0.0.1:4600/";
  try {
    const client = await connect({ apiKey: "k", fetchImpl: async (u) => { url = u; return reply(200, eventAnswer); } });
    await call(client, "moderate_text", { text: "x" });
  } finally {
    if (saved === undefined) delete process.env.NEOMECHANICAL_API_BASE_URL;
    else process.env.NEOMECHANICAL_API_BASE_URL = saved;
  }
  assert.equal(url, "http://127.0.0.1:4600/v1/events");
});

test("moderate_image refuses a link that is not http(s) before any call", async () => {
  let calls = 0;
  const client = await connect({ ...fast, fetchImpl: async () => {
    calls += 1;
    return reply(200, eventAnswer);
  } });
  for (const imageUrl of ["ftp://x.test/a.png", "javascript:alert(1)", "file:///etc/passwd"]) {
    const result = await call(client, "moderate_image", { imageUrl });
    assert.equal(result.isError, true, imageUrl);
  }
  assert.equal(calls, 0);
});

test("package: unscoped name, licence file, repository, homepage and a registry name that matches server.json", async () => {
  const { readFileSync, existsSync } = await import("node:fs");
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(pkg.name, "neomechanical-mcp");
  assert.ok(pkg.repository?.url && pkg.homepage && pkg.bugs?.url && pkg.mcpName);
  const listing = JSON.parse(readFileSync(new URL("../server.json", import.meta.url), "utf8"));
  assert.equal(listing.name, pkg.mcpName);
  assert.equal(listing.version, pkg.version);
  assert.equal(listing.packages[0].identifier, pkg.name);
  assert.equal(listing.packages[0].version, pkg.version);
  assert.ok(listing.description.length <= 100);
  assert.equal(pkg.license, "MIT");
  assert.match(readFileSync(new URL("../LICENSE", import.meta.url), "utf8"), /^MIT License/);
  assert.ok(existsSync(new URL("../LICENSE", import.meta.url)));
});
