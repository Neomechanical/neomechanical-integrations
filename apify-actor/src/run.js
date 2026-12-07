import { FREE_PLAN_CHECK_LIMIT } from "./billing.js";
import { collectItems, processItems, RunStopError } from "./client.js";

const PROGRESS_LOG_EVERY = 50;

/**
 * One run, with everything it touches passed in so a test can drive it. `state.done` maps an item's index to
 * "ok" or "failed"; it is kept by Actor.useState, so a restarted run does not check or bill a finished item again.
 * Returns `{ message, failRun }`; throws RunStopError when the key is refused or credits are gone.
 */
export async function runModeration({ input, apiKey = input.apiKey, meter = null, setOutput = async () => {}, readPage, pushData, state, runId, log = () => {}, setStatus = async () => {}, fetchImpl }) {
  const { items, skipped } = await collectItems(input, readPage);
  if (items.length === 0) {
    return { failRun: true, message: skipped > 0 ? `Nothing to check: all ${skipped} entries had no text or image link.` : "Nothing to check. Add texts, image links or a dataset id." };
  }
  state.done ??= {};
  const countOf = (outcome) => Object.values(state.done).filter((value) => value === outcome).length;
  const { limitReached } = await processItems(items, {
    apiKey: apiKey.trim(),
    meter,
    concurrency: input.maxConcurrency ?? 5,
    maxRetries: input.maxRetries ?? 3,
    persistence: input.storeNothing ? "no_store" : "store_metadata_only",
    fetchImpl,
    idempotencyPrefix: runId,
    skip: (index) => state.done[index] !== undefined,
    onRow: async (row, index) => {
      await pushData(row);
      state.done[index] = row.error ? "failed" : "ok";
      const finished = Object.keys(state.done).length;
      if (finished % PROGRESS_LOG_EVERY === 0) log(`Checked ${finished} of ${items.length} items.`);
    }
  });
  const ok = countOf("ok");
  const failed = countOf("failed");
  const skippedNote = skipped > 0 ? `, ${skipped} skipped (no text or image link)` : "";
  const finished = Object.keys(state.done).length;
  const limitNote = meter?.freeLimitReached
    ? ` The free limit of ${FREE_PLAN_CHECK_LIMIT} checks per run was reached: ${finished} of ${items.length} items were checked. A paid Apify plan or your own API key (https://neomechanical.com/pricing) lifts it.`
    : limitReached
      ? ` Stopped at your maximum charge per run: ${finished} of ${items.length} items were checked. Raise the limit and run again to check the rest.`
      : "";
  const message = limitReached
    ? `Checked ${finished} of ${items.length} items: ${ok} ok, ${failed} failed${skippedNote}.${limitNote}`
    : `Checked ${items.length} items: ${ok} ok, ${failed} failed${skippedNote}.`;
  await setStatus(message);
  await setOutput({ message, itemsTotal: items.length, itemsChecked: finished, stoppedAtChargeLimit: limitReached && !meter?.freeLimitReached, stoppedAtFreeLimit: Boolean(meter?.freeLimitReached), charged: meter ? { ...meter.counts } : null });
  if (failed > 0 && ok === 0) return { failRun: true, message: `${message} Every item failed. See the error column of the dataset.` };
  return { failRun: false, message };
}

export { RunStopError };
