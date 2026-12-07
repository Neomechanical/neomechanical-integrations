/** Pay-per-event event names. Their prices are set in the Apify Console (Actor, Publication, Monetization). */
export const TEXT_EVENT = "text-check";
export const IMAGE_EVENT = "image-check";

/** The events one item costs: one per text and one per image link. */
export function eventsFor(item) {
  const events = [];
  if (typeof item.text === "string" && item.text.trim()) events.push(TEXT_EVENT);
  if (item.imageUrl) events.push(IMAGE_EVENT);
  return events;
}

/**
 * Keeps a run inside the buyer's maximum charge. `remaining(eventName)` says how many more of an event the limit
 * allows; `charge({ eventName, idempotencyKey })` is Actor.charge. An item is reserved before it is checked, so
 * parallel checks never run past the limit, and charged only after a successful check.
 */
export function createMeter({ remaining, charge }) {
  const room = {};
  const loading = {};
  const counts = { [TEXT_EVENT]: 0, [IMAGE_EVENT]: 0 };
  let limitReached = false;

  // Read the allowance once per event; then check and take room with no await between, so parallel items cannot race.
  const load = async (events) => {
    for (const eventName of events) {
      loading[eventName] ??= Promise.resolve(remaining(eventName)).then((count) => {
        room[eventName] = count;
      });
      await loading[eventName];
    }
  };

  return {
    get limitReached() {
      return limitReached;
    },
    counts,
    /** True when every event of the item fits under the limit; takes that room. */
    async reserve(item) {
      const events = eventsFor(item);
      await load(events);
      for (const eventName of events) {
        if (room[eventName] < 1) {
          limitReached = true;
          return false;
        }
      }
      for (const eventName of events) room[eventName] -= 1;
      return true;
    },
    /** Gives the room back for an item that was not checked. */
    release(item) {
      for (const eventName of eventsFor(item)) room[eventName] += 1;
    },
    /** Charges a checked item. The same key for the same item means a restart is not charged twice. */
    async commit(item, key) {
      for (const eventName of eventsFor(item)) {
        const result = await charge({ eventName, idempotencyKey: `${key}:${eventName}` });
        if (result?.eventChargeLimitReached) limitReached = true;
        counts[eventName] += result?.chargedCount ?? 1;
      }
    }
  };
}
