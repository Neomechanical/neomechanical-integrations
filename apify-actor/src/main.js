import crypto from "node:crypto";
import { Actor } from "apify";
import { runModeration, RunStopError } from "./run.js";

await Actor.init();
try {
  const input = (await Actor.getInput()) ?? {};
  if (typeof input.apiKey !== "string" || !input.apiKey.trim()) {
    await Actor.fail("No API key. Add your Neomechanical API key in the input (see https://neomechanical.com).");
  } else {
    const readPage = async (datasetId, { offset, limit, fields }) => {
      const dataset = await Actor.openDataset(datasetId);
      return (await dataset.getData({ offset, limit, fields, skipEmpty: false })).items;
    };
    // The same run id on a restart gives the same key for the same item, so the API replays it and bills it once.
    const runId = process.env.ACTOR_RUN_ID || `local-${crypto.randomUUID()}`;
    const state = await Actor.useState("PROGRESS", { done: {} });
    const { failRun, message } = await runModeration({
      input,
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
