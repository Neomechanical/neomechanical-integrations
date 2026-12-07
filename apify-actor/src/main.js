import crypto from "node:crypto";
import { Actor } from "apify";
import { createMeter, freeLimitFor } from "./billing.js";
import { runModeration, RunStopError } from "./run.js";

const NO_KEY_MESSAGE =
  "No API key. Add your Neomechanical API key in the input (see https://neomechanical.com/pricing), or run the Actor without a key and pay per check with Apify credits.";

await Actor.init();
try {
  const input = (await Actor.getInput()) ?? {};
  const ownKey = typeof input.apiKey === "string" ? input.apiKey.trim() : "";
  const operatorKey = (process.env.NEOMECHANICAL_API_KEY ?? "").trim();
  if (!ownKey && !operatorKey) {
    await Actor.fail(NO_KEY_MESSAGE);
  } else {
    // Their own key: they pay Neomechanical directly and no event is charged. No key: ours, charged per check.
    const manager = Actor.getChargingManager();
    const meter = ownKey
      ? null
      : createMeter({
          freeLimit: freeLimitFor({ ownKey: false, userIsPaying: process.env.APIFY_USER_IS_PAYING }),
          remaining: async (eventName) => manager.calculateMaxEventChargeCountWithinLimit(eventName),
          charge: (options) => Actor.charge(options)
        });
    console.log(ownKey ? "Using your API key. No pay-per-check charge applies." : "No API key given. Each check is charged as a pay-per-event charge.");
    const readPage = async (datasetId, { offset, limit, fields }) => {
      const dataset = await Actor.openDataset(datasetId);
      return (await dataset.getData({ offset, limit, fields, skipEmpty: false })).items;
    };
    // The same run id on a restart gives the same key for the same item, so the API replays it and bills it once.
    const runId = process.env.ACTOR_RUN_ID || `local-${crypto.randomUUID()}`;
    const state = await Actor.useState("PROGRESS", { done: {} });
    const { failRun, message } = await runModeration({
      input,
      apiKey: ownKey || operatorKey,
      meter,
      setOutput: (output) => Actor.setValue("OUTPUT", output),
      readPage,
      pushData: (row) => Actor.pushData(row),
      state,
      runId,
      log: (line) => console.log(line),
      setStatus: (text) => Actor.setStatusMessage(text)
    });
    if (failRun) await Actor.fail(message);
    else console.log(message);
  }
} catch (error) {
  // The API's own message, or one written here. The key only travels in a request header, never in a message.
  await Actor.fail(error instanceof RunStopError ? error.message : `The run stopped: ${error?.message || error?.name || "Error"}`);
}
await Actor.exit();
